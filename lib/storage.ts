import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from './firebase';

const MAX_BYTES = 5 * 1024 * 1024;
const CLOUDINARY_URL = 'https://api.cloudinary.com/v1_1/lojirksg/auto/upload';
const CLOUDINARY_PRESET = 'chofera_preset';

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
      const response = await fetch(uri);
      const blob = await response.blob();

      if (blob.size > MAX_BYTES) {
        throw new Error('El archivo supera el tamaño máximo permitido de 5 MB');
      }

      const formData = new FormData();
      const archivo = new File([blob], nombreArchivo, {
        type: blob.type || tipoArchivo,
      });
      formData.append('file', archivo);
      formData.append('upload_preset', CLOUDINARY_PRESET);

      const uploadRes = await fetch(CLOUDINARY_URL, {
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