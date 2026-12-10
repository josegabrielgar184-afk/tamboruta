import { Redirect } from 'expo-router';

/**
 * Pantalla antigua de planes: escribía en `pagos_verificacion` (colección que el Admin nunca revisa)
 * y se auto-aprobaba el plan gratis desde el cliente. El flujo real de planes y comprobantes
 * está en Perfil y usa `solicitudes_membresia`, así que esta ruta solo redirige allí.
 */
export default function PlanesRedirect() {
  return <Redirect href="/(tabs)/perfil" />;
}
