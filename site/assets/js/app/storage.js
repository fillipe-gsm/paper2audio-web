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
 *
 * @typedef {Object} SynthesisState
 * @property {string} documentId
 * @property {"in_progress" | "done" | "error"} status
 * @property {string} engine
 * @property {"nano" | "pico"} variant
 * @property {"int4" | "int8"} weights
 * @property {string} voice
 * @property {number} totalChunks
 * @property {number} completedChunks
 * @property {number} sampleRate
 * @property {number} seconds
 * @property {string} textSignature signature of the chunk texts at run start
 * @property {string} updatedAt
 *
 * @typedef {Object} AudioChunk
 * @property {string} id `${documentId}:${index}`
 * @property {string} documentId
 * @property {number} index
 * @property {string} [text] the chunk text this audio was made from
 * @property {string} [variant] engine variant this audio was made with
 * @property {ArrayBuffer} pcm int16 mono samples (headerless)
 * @property {number} seconds
 * @property {string} createdAt
 */

const DB_NAME = "paper-to-audio-ui";
const DB_VERSION = 3;
const STORE = "conversions";
const CHUNK_STORE = "audioChunks";
const SYNTH_STORE = "synthesis";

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
        // Version 3 adds synthesis stores. The upgrade is additive: existing
        // v2 conversion records are kept untouched.
        if (!db.objectStoreNames.contains(CHUNK_STORE)) {
          const chunks = db.createObjectStore(CHUNK_STORE, { keyPath: "id" });
          chunks.createIndex("documentId", "documentId");
        }
        if (!db.objectStoreNames.contains(SYNTH_STORE)) {
          db.createObjectStore(SYNTH_STORE, { keyPath: "documentId" });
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
  const chunkKeys = await audioChunkKeys(db, documentId);
  const transaction = db.transaction(
    [STORE, CHUNK_STORE, SYNTH_STORE],
    "readwrite",
  );
  transaction.objectStore(STORE).delete(documentId);
  const chunks = transaction.objectStore(CHUNK_STORE);
  for (const key of chunkKeys) chunks.delete(key);
  transaction.objectStore(SYNTH_STORE).delete(documentId);
  await transactionDone(transaction);
}

/** @returns {Promise<void>} */
export async function clearConversions() {
  const db = await openDatabase();
  const transaction = db.transaction(
    [STORE, CHUNK_STORE, SYNTH_STORE],
    "readwrite",
  );
  transaction.objectStore(STORE).clear();
  transaction.objectStore(CHUNK_STORE).clear();
  transaction.objectStore(SYNTH_STORE).clear();
  await transactionDone(transaction);
}

/**
 * @param {Omit<AudioChunk, "id" | "createdAt"> & { id?: string }} chunk
 * @returns {Promise<AudioChunk>}
 */
export async function putAudioChunk(chunk) {
  const db = await openDatabase();
  const row = {
    ...chunk,
    id: chunk.id ?? `${chunk.documentId}:${chunk.index}`,
    createdAt: new Date().toISOString(),
  };
  const transaction = db.transaction(CHUNK_STORE, "readwrite");
  transaction.objectStore(CHUNK_STORE).put(row);
  await transactionDone(transaction);
  return /** @type {AudioChunk} */ (row);
}

/**
 * Chunks for a document in index order.
 *
 * @param {string} documentId
 * @returns {Promise<AudioChunk[]>}
 */
export async function listAudioChunks(documentId) {
  const db = await openDatabase();
  const transaction = db.transaction(CHUNK_STORE, "readonly");
  const rows = await requestResult(
    transaction.objectStore(CHUNK_STORE).index("documentId").getAll(documentId),
  );
  await transactionDone(transaction);
  return /** @type {AudioChunk[]} */ (rows).sort((a, b) => a.index - b.index);
}

/**
 * A single chunk by index — the memory-light way to walk a document's audio
 * during assembly (no getAll that materializes every PCM buffer at once).
 *
 * @param {string} documentId
 * @param {number} index
 * @returns {Promise<AudioChunk | null>}
 */
export async function getAudioChunk(documentId, index) {
  const db = await openDatabase();
  const transaction = db.transaction(CHUNK_STORE, "readonly");
  const row = await requestResult(
    transaction.objectStore(CHUNK_STORE).get(`${documentId}:${index}`),
  );
  await transactionDone(transaction);
  return /** @type {AudioChunk | null} */ (row ?? null);
}

/**
 * Contiguous completion count for resuming (`n` means 0..n-1 are stored).
 *
 * @param {string} documentId
 * @param {number} totalChunks
 * @returns {Promise<number>}
 */
export async function completedChunkCount(documentId, totalChunks) {
  const chunks = await listAudioChunks(documentId);
  let count = 0;
  for (const chunk of chunks) {
    if (chunk.index !== count) break;

    count += 1;
  }
  return Math.min(count, Math.max(0, totalChunks));
}

/**
 * A chunk's bookkeeping fields without its PCM payload — the cheap way to
 * decide whether a stored checkpoint is still valid for the current text.
 *
 * @param {string} documentId
 * @param {number} index
 * @returns {Promise<{ index: number, text?: string, variant?: string, seconds: number } | null>}
 */
export async function getAudioChunkMeta(documentId, index) {
  const db = await openDatabase();
  const transaction = db.transaction(CHUNK_STORE, "readonly");
  const row = await requestResult(
    transaction.objectStore(CHUNK_STORE).get(`${documentId}:${index}`),
  );
  await transactionDone(transaction);

  if (!row) return null;

  return {
    index: /** @type {any} */ (row).index,
    text: /** @type {any} */ (row).text,
    variant: /** @type {any} */ (row).variant,
    seconds: /** @type {any} */ (row).seconds ?? 0,
  };
}

/**
 * @param {string} documentId
 * @returns {Promise<void>}
 */
export async function deleteAudioChunks(documentId) {
  const db = await openDatabase();
  const keys = await audioChunkKeys(db, documentId);
  const transaction = db.transaction(CHUNK_STORE, "readwrite");
  const store = transaction.objectStore(CHUNK_STORE);
  for (const key of keys) store.delete(key);
  await transactionDone(transaction);
}

/**
 * Primary keys of a document's audio chunks.
 *
 * @param {IDBDatabase} db
 * @param {string} documentId
 * @returns {Promise<IDBValidKey[]>}
 */
function audioChunkKeys(db, documentId) {
  const transaction = db.transaction(CHUNK_STORE, "readonly");
  const request = transaction
    .objectStore(CHUNK_STORE)
    .index("documentId")
    .getAllKeys(documentId);
  return requestResult(request);
}

/**
 * @param {Omit<SynthesisState, "updatedAt">} state
 * @returns {Promise<SynthesisState>}
 */
export async function putSynthesisState(state) {
  const db = await openDatabase();
  const row = { ...state, updatedAt: new Date().toISOString() };
  const transaction = db.transaction(SYNTH_STORE, "readwrite");
  transaction.objectStore(SYNTH_STORE).put(row);
  await transactionDone(transaction);
  return /** @type {SynthesisState} */ (row);
}

/**
 * @param {string} documentId
 * @returns {Promise<SynthesisState | null>}
 */
export async function getSynthesisState(documentId) {
  const db = await openDatabase();
  const transaction = db.transaction(SYNTH_STORE, "readonly");
  const row = await requestResult(
    transaction.objectStore(SYNTH_STORE).get(documentId),
  );
  await transactionDone(transaction);
  return /** @type {SynthesisState | null} */ (row ?? null);
}

/**
 * @param {string} documentId
 * @returns {Promise<void>}
 */
export async function deleteSynthesisState(documentId) {
  const db = await openDatabase();
  const transaction = db.transaction(SYNTH_STORE, "readwrite");
  transaction.objectStore(SYNTH_STORE).delete(documentId);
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
