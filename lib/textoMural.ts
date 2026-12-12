/**
 * Filtro de texto para el Mural, Al Día y sus comentarios (compartido por varias pantallas).
 * Bloquea celulares, enlaces/redes sociales, coqueteos e insultos.
 */

/** Minúsculas y sin tildes, para comparar palabras sin importar acentos. */
function normalizarParaFiltro(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/** true solo si la palabra o frase aparece COMPLETA (no dentro de otra: "solicita" ≠ "cita"). */
function contienePalabraCompleta(textoNormalizado: string, palabra: string): boolean {
  const escapada = palabra.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(^|[^a-z0-9])${escapada}($|[^a-z0-9])`).test(textoNormalizado);
}

// Palabras y frases completas (sin tildes). Se evitaron palabras sueltas que bloquean
// avisos normales: "cita" (solicita), "sex" (sexto), "mi cuarto" (alquilo mi cuarto), "soltera".
const PALABRAS_CENSURADAS = [
  'busco pareja',
  'busco novia',
  'busco novio',
  'chica linda',
  'chico lindo',
  'ven a mi cuarto',
  'ven a mi cama',
  'sexo',
  'sex',
  'puta',
  'puto',
  'mierda',
  'carajo',
  'imbecil',
  'idiota',
];

export function contieneTextoProhibido(texto: string): { valido: boolean; razon: string } {
  const t = normalizarParaFiltro(texto);

  // Sin celulares en avisos ni comentarios: los vecinos coordinan dentro de TamboRuta
  const soloDigitos = t.replace(/[\s.\-()]/g, '');
  if (/(?:\+?51)?9\d{8}/.test(soloDigitos)) {
    return {
      valido: false,
      razon:
        'Por seguridad no se permiten números de celular. Coordina aquí mismo en los comentarios del aviso.',
    };
  }

  const linkRegex = /(https?:\/\/|www\.|wa\.me|instagram\.com|facebook\.com|tiktok\.com|@[a-z0-9_.]{3,})/;
  if (linkRegex.test(t)) {
    return {
      valido: false,
      razon: 'No se permiten enlaces ni usuarios de redes sociales. Todo se coordina aquí adentro.',
    };
  }

  for (const palabra of PALABRAS_CENSURADAS) {
    if (contienePalabraCompleta(t, palabra)) {
      return {
        valido: false,
        razon:
          'El Mural es un espacio respetuoso para la comunidad de Tambogrande y CP3. No se permiten coqueteos ni insultos.',
      };
    }
  }

  return { valido: true, razon: '' };
}
