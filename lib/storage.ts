import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from './firebase';

const MAX_BYTES = 5 * 1024 * 1024;
const CLOUDINARY_URL = 'https://api.cloudinary.com/v1_1/lojirksg/auto/upload';
const CLOUDINARY_PRESET = 'chofera_preset';
const MAX_ANCHO_WEB = 900;
const CALIDAD_JPEG_WEB = 0.72;
const TIMEOUT_SUBIDA_MS = 20000;

async function comprimirImagenWeb(blob: Blob): Promise<Blob> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    blob.type.startsWith('image/gif')
  ) {
    return blob;
  }

  try {
    const bitmap = await createImageBitmap(blob);
    const anchoOriginal = bitmap.width || MAX_ANCHO_WEB;
    const altoOriginal = bitmap.height || MAX_ANCHO_WEB;
    const escala = anchoOriginal > MAX_ANCHO_WEB ? MAX_ANCHO_WEB / anchoOriginal : 1;
    const anchoFinal = Math.max(1, Math.round(anchoOriginal * escala));
    const altoFinal = Math.max(1, Math.round(altoOriginal * escala));

    const canvas = document.createElement('canvas');
    canvas.width = anchoFinal;
    canvas.height = altoFinal;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close?.();
      return blob;
    }

    ctx.drawImage(bitmap, 0, 0, anchoFinal, altoFinal);
    bitmap.close?.();

    const comprimido = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((out) => resolve(out), 'image/jpeg', CALIDAD_JPEG_WEB);
    });

    if (comprimido && comprimido.size > 0 && comprimido.size < blob.size) {
      return comprimido;
    }
    return blob;
  } catch {
    return blob;
  }
}

async function fetchConTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = TIMEOUT_SUBIDA_MS
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...init,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('La subida tardó demasiado. Revisa tu señal e intenta de nuevo.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Sube un archivo local (imagen o audio) a Cloudinary y retorna la URL segura.
 * Compatible con Web (Blob/FormData) y nativo (FileSystem.uploadAsync).
 */
export async function subirImagenStorage(
  uri: string,
  ruta: string
): Promise<string> {
  if (!uri) throw new Error('La URI es inválida');
  if (uri.startsWith('http')) return uri;

  const esAudio = ruta.endsWith('.m4a') || ruta.endsWith('.mp3') || ruta.endsWith('.wav');
  const tipoArchivo = esAudio ? 'audio/mp4' : 'image/jpeg';
  const nombreArchivo = ruta.split('/').pop() || (esAudio ? 'audio.m4a' : 'imagen.jpg');

  try {
    if (Platform.OS === 'web') {
      const response = await fetchConTimeout(uri, {}, 10000);
      let blob = await response.blob();

      if (!esAudio && blob.type.startsWith('image/')) {
        blob = await comprimirImagenWeb(blob);
      }

      if (blob.size > MAX_BYTES) {
        throw new Error('El archivo supera el tamaño máximo permitido de 5 MB');
      }

      const formData = new FormData();
      const mimeFinal = blob.type || tipoArchivo;
      const nombreFinal =
        !esAudio && mimeFinal === 'image/jpeg' && !nombreArchivo.toLowerCase().endsWith('.jpg')
          ? `${nombreArchivo.replace(/\.[^/.]+$/, '') || 'imagen'}.jpg`
          : nombreArchivo;

      const archivo = new File([blob], nombreFinal, { type: mimeFinal });
      formData.append('file', archivo);
      formData.append('upload_preset', CLOUDINARY_PRESET);

      const uploadRes = await fetchConTimeout(CLOUDINARY_URL, {
        method: 'POST',
        body: formData,
      });

      const data = await uploadRes.json();
      if (!uploadRes.ok || !data.secure_url) {
        throw new Error(data.error?.message || 'Error en subida web');
      }
      return data.secure_url;
    }

    const finalUri = uri.startsWith('file://') ? uri : `file://${uri}`;
    const upload = await FileSystem.uploadAsync(
      CLOUDINARY_URL,
      finalUri,
      {
        fieldName: 'file',
        httpMethod: 'POST',
        uploadType: 1, // FileSystem.FileSystemUploadType.MULTIPART = 1
        parameters: { upload_preset: CLOUDINARY_PRESET },
      }
    );

    const data = JSON.parse(upload.body);
    if (upload.status !== 200) throw new Error(data.error?.message || 'Error en subida');
    return data.secure_url;
  } catch (error) {
    console.error('Error:', error);
    throw error;
  }
}

export async function subirAudioStorage(uri: string): Promise<string> {
  return subirImagenStorage(uri, 'audio.m4a');
}

export { subirImagenStorage as uploadFileToStorage };
export { ref, uploadBytes, getDownloadURL, storage };