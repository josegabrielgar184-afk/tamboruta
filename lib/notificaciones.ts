import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

let swRegistration: ServiceWorkerRegistration | null = null;

async function asegurarServiceWorkerWeb(): Promise<ServiceWorkerRegistration | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (!('serviceWorker' in navigator)) return null;

  try {
    if (!swRegistration) {
      // updateViaCache 'none': el navegador siempre baja sw.js fresco (nunca de su caché HTTP)
      swRegistration = await navigator.serviceWorker.register('/sw.js', {
        updateViaCache: 'none',
      });
      // Busca una versión nueva del service worker en cada carga de la app
      swRegistration.update().catch(() => {});
    }
    return swRegistration;
  } catch {
    return null;
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    await asegurarServiceWorkerWeb();
    try {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission === 'denied') return false;
      const permission = await Notification.requestPermission();
      return permission === 'granted';
    } catch {
      return false;
    }
  }

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    return finalStatus === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleNotification(title: string, body: string) {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !('Notification' in window)) return;

    try {
      if (Notification.permission === 'default') {
        await Notification.requestPermission();
      }
      if (Notification.permission !== 'granted') return;

      const reg = await asegurarServiceWorkerWeb();
      const opciones: any = {
        body,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-maskable-192.png',
        vibrate: [250, 120, 250],
        tag: `tamboruta-${Date.now()}`,
        renotify: true,
        data: { url: '/' },
      };

      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, opciones);
      } else {
        const notif = new Notification(title, opciones);
        notif.onclick = () => {
          window.focus();
          notif.close();
        };
      }
    } catch {}
    return;
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
      },
      trigger: null,
    });
  } catch {}
}
/**
 * Registra el service worker al abrir la app en la web (sin pedir permisos).
 * Es requisito para que Chrome ofrezca "Instalar TamboRuta" y para el modo sin señal.
 */
export function registrarServiceWorker(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!('serviceWorker' in navigator)) return;
  // Espera a que termine de cargar la página para no competir con la descarga de la app
  if (document.readyState === 'complete') {
    asegurarServiceWorkerWeb();
  } else {
    window.addEventListener('load', () => asegurarServiceWorkerWeb(), { once: true });
  }
}
