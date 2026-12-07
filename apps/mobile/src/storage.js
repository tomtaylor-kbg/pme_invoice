import { Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";

const SESSION_STORAGE_KEY = "facturation.mobile.session";

const databasePromise =
  Platform.OS === "web" || process.env.NODE_ENV === "test"
    ? null
    : SQLite.openDatabaseAsync("ozotoo-invoice.db");
const initializedDatabase = databasePromise?.then(async (database) => {
  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS app_storage (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  return database;
});

async function getDatabase() {
  if (!initializedDatabase)
    throw new Error("SQLite n’est pas disponible sur cette plateforme.");
  return initializedDatabase;
}

export async function getStoredValue(key) {
  if (process.env.NODE_ENV === "test") return null;
  if (Platform.OS === "web")
    return globalThis.localStorage?.getItem(key) || null;
  if (key === SESSION_STORAGE_KEY) {
    const secureValue = await SecureStore.getItemAsync(key);
    if (secureValue !== null) return secureValue;

    const database = await getDatabase();
    const row = await database.getFirstAsync(
      "SELECT value FROM app_storage WHERE key = ?",
      key,
    );
    if (!row?.value) return null;

    await SecureStore.setItemAsync(key, row.value);
    await database.runAsync("DELETE FROM app_storage WHERE key = ?", key);
    return row.value;
  }
  const database = await getDatabase();
  const row = await database.getFirstAsync(
    "SELECT value FROM app_storage WHERE key = ?",
    key,
  );
  return row?.value || null;
}

export async function setStoredValue(key, value) {
  if (process.env.NODE_ENV === "test") return;
  if (Platform.OS === "web")
    return globalThis.localStorage?.setItem(key, value);
  if (key === SESSION_STORAGE_KEY)
    return SecureStore.setItemAsync(key, String(value));
  const database = await getDatabase();
  await database.runAsync(
    "INSERT INTO app_storage (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    key,
    String(value),
  );
}

export async function deleteStoredValue(key) {
  if (process.env.NODE_ENV === "test") return;
  if (Platform.OS === "web") return globalThis.localStorage?.removeItem(key);
  if (key === SESSION_STORAGE_KEY) {
    await SecureStore.deleteItemAsync(key);
    const database = await getDatabase();
    await database.runAsync("DELETE FROM app_storage WHERE key = ?", key);
    return;
  }
  const database = await getDatabase();
  await database.runAsync("DELETE FROM app_storage WHERE key = ?", key);
}

export async function getCachedJson(key) {
  const value = await getStoredValue(`cache:${key}`);
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function setCachedJson(key, value) {
  await setStoredValue(`cache:${key}`, JSON.stringify(value));
}

export async function clearStoredCache() {
  if (Platform.OS === "web") {
    for (let index = 0; index < globalThis.localStorage.length; index += 1) {
      const key = globalThis.localStorage.key(index);
      if (key?.startsWith("cache:")) globalThis.localStorage.removeItem(key);
    }
    return;
  }
  const database = await getDatabase();
  await database.runAsync("DELETE FROM app_storage WHERE key LIKE 'cache:%'");
}
