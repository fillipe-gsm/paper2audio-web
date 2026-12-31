/**
 * Browser-local conversion history.
 *
 * IndexedDB is used instead of localStorage because it can store the original
 * PDF alongside the extracted document. Every record is local to this
 * browser only — the v2 service is stateless and keeps nothing — and can be
 * forgotten with one action.
 *
 * @typedef {Object} ConversionRecord
 * @property {string} documentId
 * @property {string} title
 * @property {string} authors
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {ArrayBuffer | null} pdf
 * @property {string | null} pdfName
 * @property {string | null} pdfType
 * @property {number | null} pdfSize
 * @property {any | null} document
 */

const DB_NAME = "paper-to-audio-ui";
const DB_VERSION = 2;
const STORE = "conversions";

/** @type {Promise<IDBDatabase> | null} */
let dbPromise = null;

/** @returns {Promise<IDBDatabase>} */
export function openDatabase() {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error("IndexedDB is unavailable"));
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = request.result;
        // Version 2 changed the record shape (stateless v2: no server-side
        // expiry, no jobs); v1-era records only ever lived on this same
        // origin, so they are dropped instead of migrated.
        if (
          db.objectStoreNames.contains(STORE) &&
          /** @type {IDBVersionChangeEvent} */ (event).oldVersion < 2
        ) {
          db.deleteObjectStore(STORE);
        }
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: "documentId" });
        }
        const store = request.transaction?.objectStore(STORE);
        if (store && !store.indexNames.contains("updatedAt")) {
          store.createIndex("updatedAt", "updatedAt");
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not open the local database"));
      request.onblocked = () =>
        reject(new Error("The local database is blocked by another tab"));
    }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }

  return dbPromise;
}

/** @returns {Promise<void>} */
export async function closeDatabase() {
  if (!dbPromise) return;
  try {
    const db = await dbPromise;
    db.close();
  } finally {
    dbPromise = null;
  }
}

/**
 * Collision-resistant suffix for record ids (`${slug}-${suffix}`).
 *
 * @returns {string}
 */
export function newRecordId() {
  const uuid = globalThis.crypto?.randomUUID?.() ?? "";
  return uuid ? uuid.slice(0, 8) : Date.now().toString(36).slice(-8);
}

/** @returns {Promise<void>} */
export async function deleteDatabase() {
  await closeDatabase();
  if (!globalThis.indexedDB) return;

  await new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve(undefined);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not delete the local database"));
    request.onblocked = () =>
      reject(new Error("The local database is blocked by another tab"));
  });
}

/**
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Local database request failed"));
  });
}

/**
 * @param {IDBTransaction} transaction
 * @returns {Promise<void>}
 */
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Local database write failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Local database write aborted"));
  });
}

/**
 * @param {ConversionRecord} record
 * @returns {Promise<ConversionRecord>}
 */
export async function putConversion(record) {
  const db = await openDatabase();
  const next = {
    ...record,
    updatedAt: record.updatedAt || new Date().toISOString(),
  };
  const transaction = db.transaction(STORE, "readwrite");
  transaction.objectStore(STORE).put(next);
  await transactionDone(transaction);
  return next;
}

/**
 * @param {string} documentId
 * @returns {Promise<ConversionRecord | null>}
 */
export async function getConversion(documentId) {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, "readonly");
  const record = await requestResult(
    transaction.objectStore(STORE).get(documentId),
  );
  await transactionDone(transaction);
  return /** @type {ConversionRecord | null} */ (record ?? null);
}

/**
 * @param {string} documentId
 * @param {Partial<ConversionRecord>} patch
 * @returns {Promise<ConversionRecord | null>}
 */
export async function patchConversion(documentId, patch) {
  const existing = await getConversion(documentId);
  if (!existing) return null;
  return putConversion({
    ...existing,
    ...patch,
    documentId,
    updatedAt: new Date().toISOString(),
  });
}

/** @returns {Promise<ConversionRecord[]>} */
export async function listConversions() {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, "readonly");
  const records = await requestResult(
    transaction.objectStore(STORE).getAll(),
  );
  await transactionDone(transaction);

  return /** @type {ConversionRecord[]} */ (records).sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt)),
  );
}

/**
 * @param {string} documentId
 * @returns {Promise<void>}
 */
export async function deleteConversion(documentId) {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, "readwrite");
  transaction.objectStore(STORE).delete(documentId);
  await transactionDone(transaction);
}

/** @returns {Promise<void>} */
export async function clearConversions() {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, "readwrite");
  transaction.objectStore(STORE).clear();
  await transactionDone(transaction);
}

/**
 * Keep only the newest `maxRecords` records (v2 keeps nothing server-side,
 * so there is no expiry — just a local cap).
 *
 * @param {number} [now]
 * @param {number} [maxRecords]
 * @returns {Promise<{ removed: number, kept: ConversionRecord[] }>}
 */
export async function pruneExpired(now = Date.now(), maxRecords = 20) {
  const records = await listConversions();
  const kept = records.slice(0, Math.max(0, maxRecords));
  const removed = new Set();

  for (const record of records) {
    if (!kept.includes(record)) {
      await deleteConversion(record.documentId);
      removed.add(record.documentId);
    }
  }

  return { removed: removed.size, kept };
}
