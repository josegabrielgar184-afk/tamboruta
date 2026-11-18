import { Platform } from 'react-native';
import { initializeApp } from 'firebase/app';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  getFirestore,
} from 'firebase/firestore';
import {
  initializeAuth,
  getAuth,
  // @ts-ignore: getReactNativePersistence se exporta en el bundle de React Native
  getReactNativePersistence,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: 'AIzaSyAwnzysIaVPTJ4ccJE8FMKFnqyssmz0kQ8',
  authDomain: 'e-rincondedos.firebaseapp.com',
  projectId: 'e-rincondedos',
  storageBucket: 'e-rincondedos.firebasestorage.app',
  messagingSenderId: '233474352081',
  appId: '1:233474352081:web:d1a9d70b9d8c05a291b6f0',
  measurementId: 'G-HJ0D8WH9NH',
};

export const app = initializeApp(firebaseConfig);

let firestoreDb;
if (Platform.OS === 'web') {
  try {
    firestoreDb = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    firestoreDb = getFirestore(app);
  }
} else {
  firestoreDb = getFirestore(app);
}

let firebaseAuth;
if (Platform.OS === 'web') {
  firebaseAuth = getAuth(app);
} else {
  try {
    firebaseAuth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch {
    firebaseAuth = getAuth(app);
  }
}

export const db = firestoreDb;
export const auth = firebaseAuth;
export const storage = getStorage(app);