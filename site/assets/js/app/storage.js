/**
 * Browser-local conversion history.
 *
 * IndexedDB is used instead of localStorage because it can store the original
 * PDF and the downloaded audio as Blobs. Every record is a bearer capability:
 * it is local to this browser, expires with the server document, and can be
 * forgotten with one action.
 *
 * @typedef {Object} AudioMeta
 * @property {string} filename
 * @property {string} contentType
 * @property {number} bytes
 * @property {string} savedAt
 *
 * @typedef {Object} ConversionRecord
 * @property {string} documentId
 * @property {string} title
 * @property {string} authors
 * @property {string} createdAt
 * @property {string} expiresAt
 * @property {string} updatedAt
 * @property {ArrayBuffer | null} pdf
 * @property {string | null} pdfName
 * @property {string | null} pdfType
 * @property {number | null} pdfSize
 * @property {any | null} document
 * @property {any | null} estimate
 * @property {Record<string, any>} analysis
 * @property {string} voice
 * @property {string | number} maxMinutes
 * @property {string[]} formats
 * @property {string | null} jobId
 * @property {any | null} job
 * @property {Record<string, ArrayBuffer>} audio
 * @property {Record<string, AudioMeta>} audioMeta
 */

const DB_NAME = "paper-to-audio-ui";
const DB_VERSION = 1;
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

      request.onupgradeneeded = () => {
        const db = request.result;
        const store = db.objectStoreNames.contains(STORE)
          ? request.transaction?.objectStore(STORE)
          : db.createObjectStore(STORE, { keyPath: "documentId" });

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
 * Drop expired records and keep only the newest `maxRecords`.
 *
 * @param {number} [now]
 * @param {number} [maxRecords]
 * @returns {Promise<{ removed: number, kept: ConversionRecord[] }>}
 */
export async function pruneExpired(now = Date.now(), maxRecords = 20) {
  const records = await listConversions();
  const removed = new Set();

  for (const record of records) {
    const expires = Date.parse(record.expiresAt);
    if (!Number.isFinite(expires) || expires <= now) {
      await deleteConversion(record.documentId);
      removed.add(record.documentId);
    }
  }

  const kept = records
    .filter((record) => !removed.has(record.documentId))
    .slice(0, Math.max(0, maxRecords));

  for (const record of records) {
    if (!removed.has(record.documentId) && !kept.includes(record)) {
      await deleteConversion(record.documentId);
      removed.add(record.documentId);
    }
  }

  return { removed: removed.size, kept };
}
