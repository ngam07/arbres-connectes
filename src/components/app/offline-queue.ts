"use client";

/**
 * File d'attente hors-ligne des arrosages (IndexedDB), côté page.
 * ⚠ Même base, même format que public/sw.js (synchronisation en arrière-plan)
 *   et que la page /app/hors-ligne : toute modification doit être reportée là-bas.
 *
 * Chaque arrosage porte un clientUuid : le serveur ignore les renvois (aucun doublon).
 */

export const DB_NAME = "ac-offline";
const DB_VERSION = 1;
const STORE = "waterings";
const META = "meta";
export const SYNC_TAG = "ac-waterings";
export const QUEUE_EVENT = "ac-queue-changed";

export type QueuedWatering = {
  clientUuid: string;
  token: string;
  liters: string | null;
  clientTime: string;
  photo: Blob | null;
  studentId: number;
  createdAt: number;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "clientUuid" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Collégien connecté sur ce téléphone (le service worker n'envoie que ses arrosages). */
export function setCurrentStudent(studentId: number | null) {
  return run<unknown>(META, "readwrite", (s) =>
    studentId === null ? (s.delete("studentId") as IDBRequest<unknown>) : (s.put(studentId, "studentId") as IDBRequest<unknown>),
  );
}

export async function enqueueWatering(item: QueuedWatering) {
  await run(STORE, "readwrite", (s) => s.put(item));
  window.dispatchEvent(new Event(QUEUE_EVENT));
  // Envoi en arrière-plan si le navigateur le permet (sinon : au retour du réseau, page ouverte).
  try {
    const reg = (await navigator.serviceWorker?.ready) as (ServiceWorkerRegistration & {
      sync?: { register(tag: string): Promise<void> };
    }) | undefined;
    await reg?.sync?.register(SYNC_TAG);
  } catch {
    // Background Sync indisponible : l'événement « online » de la page prendra le relais.
  }
}

export async function listQueued(studentId: number): Promise<QueuedWatering[]> {
  const all = await run<QueuedWatering[]>(STORE, "readonly", (s) => s.getAll() as IDBRequest<QueuedWatering[]>);
  return all.filter((i) => i.studentId === studentId).sort((a, b) => a.createdAt - b.createdAt);
}

function removeQueued(clientUuid: string) {
  return run(STORE, "readwrite", (s) => s.delete(clientUuid));
}

/** Réponses définitives : on retire l'arrosage de la file. 401, 5xx, réseau : on garde. */
const FINAL_REJECT = new Set([400, 403, 404, 409, 413]);

let flushing: Promise<{ sent: number; rejected: number }> | null = null;

/** Envoie les arrosages en attente (un seul envoi à la fois par page). */
export function flushQueue(studentId: number) {
  if (!flushing) {
    flushing = doFlush(studentId).finally(() => {
      flushing = null;
    });
  }
  return flushing;
}

async function doFlush(studentId: number) {
  let sent = 0;
  let rejected = 0;
  for (const item of await listQueued(studentId)) {
    const fd = new FormData();
    fd.set("token", item.token);
    fd.set("clientUuid", item.clientUuid);
    fd.set("clientTime", item.clientTime);
    if (item.liters) fd.set("liters", item.liters);
    if (item.photo) fd.set("photo", new File([item.photo], "photo.jpg", { type: item.photo.type || "image/jpeg" }));
    let res: Response;
    try {
      res = await fetch("/api/app/waterings", { method: "POST", body: fd, credentials: "same-origin" });
    } catch {
      break; // toujours pas de réseau
    }
    if (res.ok) {
      sent++;
      await removeQueued(item.clientUuid);
    } else if (FINAL_REJECT.has(res.status)) {
      rejected++;
      await removeQueued(item.clientUuid);
    } else {
      break; // session expirée ou serveur indisponible : on réessaiera
    }
  }
  if (sent || rejected) window.dispatchEvent(new Event(QUEUE_EVENT));
  return { sent, rejected };
}

/** Réduit une photo avant envoi/stockage (réseau faible) ; garde l'original en cas d'échec. */
export async function shrinkPhoto(file: File, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    return blob ?? file;
  } catch {
    return file;
  }
}
