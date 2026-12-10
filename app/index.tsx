import { Redirect } from 'expo-router';

/**
 * Modo Mirón: la portada siempre abre Rutas, con o sin cuenta.
 * Ver Rutas, Tienda y Mural es libre; el login se pide solo al pedir moto,
 * reservar, publicar o comentar (cada pantalla lo maneja en su acción).
 */
export default function IndexRedirect() {
  return <Redirect href="/(tabs)" />;
}
