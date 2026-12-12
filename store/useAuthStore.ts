import { create } from 'zustand';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { esCorreoSuperAdmin } from '@/lib/admin';
import { esCorreoInterno } from '@/lib/acceso';
import { activarPruebaGratis } from '@/lib/membresias';
import { guardarContactoPrivado, migrarContactoPublico, tieneContactoPublicoLegacy } from '@/lib/contactoPrivado';
import type { Rol, Usuario } from '@/types';

/** Roles que un usuario puede pedirse a sí mismo. Los roles de admin solo los asigna el Super Admin. */
type RolAutoasignable = Extract<Rol, 'chofer' | 'tienda'>;

interface AuthState {
  user: (Usuario & { esSuperAdmin?: boolean; plan?: string; fechaVencimiento?: number }) | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  inicializado: boolean;
  init: () => () => void;
  login: (email: string, password: string) => Promise<void>;
  loginConGoogle: () => Promise<void>;
  registrar: (
    email: string,
    password: string,
    data: { nombre: string; celular: string; caserio: string; correoContacto?: string }
  ) => Promise<void>;
  logout: () => Promise<void>;
  refrescarPerfil: () => Promise<void>;
  solicitarRol: (rol: RolAutoasignable) => Promise<void>;
}

const APP_VERSION = '1.0.0';

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  firebaseUser: null,
  loading: false,
  inicializado: false,

  init: () => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const perfil = await cargarPerfil(fbUser.uid, fbUser.email, fbUser.emailVerified);
          set({ firebaseUser: fbUser, user: perfil, inicializado: true });
        } catch {
          set({ firebaseUser: fbUser, user: null, inicializado: true });
        }
      } else {
        set({ firebaseUser: null, user: null, inicializado: true });
      }
    });
    return unsub;
  },

  login: async (email, password) => {
    set({ loading: true });
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const perfil = await cargarPerfil(cred.user.uid, cred.user.email, cred.user.emailVerified);
      set({ user: perfil, firebaseUser: cred.user });
    } finally {
      set({ loading: false });
    }
  },

  loginConGoogle: async () => {
    set({ loading: true });
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const fbUser = cred.user;
      const emailNorm = (fbUser.email || '').trim().toLowerCase();
      const esAdmin = esCorreoSuperAdmin(fbUser.email, fbUser.emailVerified);

      let perfil = await cargarPerfil(fbUser.uid, fbUser.email, fbUser.emailVerified);

      if (!perfil) {
        // El cliente ya no se asigna roles de admin ni esSuperAdmin: siempre nace como 'cliente'
        const nuevo: any = {
          uid: fbUser.uid,
          email: emailNorm,
          nombre: fbUser.displayName || 'Usuario Google',
          rol: 'cliente',
          caserio: 'CP3',
          strikes: 0,
          viajes_completados: 0,
          calificacion_promedio: 5,
          fecha_fin_prueba: null,
          ventas_mural_mes: 0,
        };
        await setDoc(
          doc(db, 'usuarios', fbUser.uid),
          { ...nuevo, createdAt: serverTimestamp() },
          { merge: true }
        );
        // esSuperAdmin solo vive en memoria para mostrar el panel (no se guarda en Firestore)
        perfil = { ...nuevo, celular: '', esSuperAdmin: esAdmin };
      }

      set({ user: perfil, firebaseUser: fbUser });
    } finally {
      set({ loading: false });
    }
  },

  registrar: async (email, password, data) => {
    set({ loading: true });
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: data.nombre });
      // Cuentas por celular: el correo interno (9XXXXXXXX@cel.tamboruta.app) no se guarda
      // en el perfil; se guarda el correo real solo si el vecino lo escribió.
      const emailNorm = esCorreoInterno(email)
        ? (data.correoContacto || '').trim().toLowerCase()
        : email.trim().toLowerCase();
      // Un correo recién registrado con contraseña no está verificado: nunca es admin aquí
      const esAdmin = esCorreoSuperAdmin(email.trim().toLowerCase(), cred.user.emailVerified);

      const nuevo: any = {
        uid: cred.user.uid,
        email: emailNorm,
        nombre: data.nombre,
        rol: 'cliente',
        caserio: data.caserio,
        ...(esCorreoInterno(email) ? { accesoConCelular: true } : {}),
        strikes: 0,
        viajes_completados: 0,
        calificacion_promedio: 5,
        fecha_fin_prueba: null,
        ventas_mural_mes: 0,
      };
      await setDoc(doc(db, 'usuarios', cred.user.uid), {
        ...nuevo,
        createdAt: serverTimestamp(),
      });
      // 🔒 El celular va al documento PRIVADO (usuarios/{uid}/privado/contacto), nunca al perfil público
      if (data.celular) await guardarContactoPrivado(cred.user.uid, { celular: data.celular }).catch(() => {});
      set({ user: { ...nuevo, celular: data.celular, esSuperAdmin: esAdmin }, firebaseUser: cred.user });
    } finally {
      set({ loading: false });
    }
  },

  logout: async () => {
    // Limpieza inmediata en memoria para destrabar cualquier pantalla
    set({ user: null, firebaseUser: null });
    try {
      await signOut(auth);
    } catch {
      // Si falla red o caché, el estado local ya quedó limpio
    }
  },

  refrescarPerfil: async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    const perfil = await cargarPerfil(fbUser.uid, fbUser.email, fbUser.emailVerified);
    set({ user: perfil });
  },

  solicitarRol: async (rol: RolAutoasignable) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    if (rol !== 'chofer' && rol !== 'tienda') return;

    // Prueba gratis única y compartida (lib/membresias): no pisa días pagados ni se repite
    await activarPruebaGratis(uid, { rol, estadoMembresia: 'activa' });
    await get().refrescarPerfil();
  },
}));

async function cargarPerfil(uid: string, email?: string | null, emailVerificado?: boolean) {
  const esAdminEmail = esCorreoSuperAdmin(email, emailVerificado);

  const snap = await getDoc(doc(db, 'usuarios', uid));
  if (!snap.exists()) {
    if (esAdminEmail) {
      return {
        uid,
        nombre: 'Super Admin',
        celular: '',
        rol: 'super_admin' as Rol,
        esSuperAdmin: true,
        caserio: 'CP3',
        strikes: 0,
        viajes_completados: 0,
        calificacion_promedio: 5,
        fecha_fin_prueba: null,
        ventas_mural_mes: 0,
      };
    }
    return null;
  }

  const d = snap.data() as any;
  // 🔒 Cuentas antiguas: el celular/Yape pasa del perfil público al documento privado (1 sola vez)
  if (tieneContactoPublicoLegacy(d)) {
    migrarContactoPublico(uid, d).catch(() => {});
  }
  const esSuperAdmin =
    esAdminEmail ||
    d.esSuperAdmin === true ||
    d.rol === 'super_admin' ||
    d.rol === 'superadmin';

  return {
    ...d,
    uid,
    nombre: d.nombre ?? '',
    celular: d.celular ?? '',
    rol: d.rol ?? 'cliente',
    esSuperAdmin,
    caserio: d.caserio ?? '',
    strikes: d.strikes ?? 0,
    viajes_completados: d.viajes_completados ?? 0,
    calificacion_promedio: d.calificacion_promedio ?? 5,
    fecha_fin_prueba: d.fecha_fin_prueba ?? null,
    ventas_mural_mes: d.ventas_mural_mes ?? 0,
  };
}

export { APP_VERSION };