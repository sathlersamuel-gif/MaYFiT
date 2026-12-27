import { supabase } from "./supabase.js";

export const REFERENCE_PHOTO_BUCKET = "exercise-reference-photos";
export const MAX_REFERENCE_PHOTO_SIZE = 2 * 1024 * 1024;

// The authenticated account is the owner, not the administrator's selected student.
export function referencePhotoOwner(authId, profile, selectedStudentId) {
  const id = String(authId || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  if (String(profile?.id || "") !== id) return null;
  if (selectedStudentId && String(selectedStudentId) !== id) return null;
  return id;
}

export function referencePhotoFilename(type) {
  const key = String(type || "").trim().toLowerCase();
  if (!key || key.length > 200) throw new Error("Exercício inválido.");
  // Hex is collision-free for distinct exercise IDs and avoids unsafe path characters.
  return Array.from(new TextEncoder().encode(key), byte => byte.toString(16).padStart(2, "0")).join("") + ".jpg";
}

export function currentReferencePhotoScope() {
  try {
    const profile = JSON.parse(sessionStorage.getItem("mayfit_user") || "null");
    return { profile, selected: sessionStorage.getItem("mayfit_selected_student_id") };
  } catch { return { profile: null, selected: null }; }
}

export async function authenticatedReferencePhotoOwner(client = supabase) {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const { profile, selected } = currentReferencePhotoScope();
  return referencePhotoOwner(data?.session?.user?.id, profile, selected);
}

async function scopedStorage(expectedOwner, client = supabase) {
  const owner = await authenticatedReferencePhotoOwner(client);
  if (!owner || owner !== expectedOwner) throw new Error("Entre na sua própria conta para usar suas fotos.");
  return client.storage.from(REFERENCE_PHOTO_BUCKET);
}

export async function listReferencePhotoNames(owner, client = supabase) {
  const storage = await scopedStorage(owner, client);
  const names = new Set();
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await storage.list(owner, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    for (const item of data || []) if (item.name) names.add(item.name);
    if (!data || data.length < 100) return names;
  }
}

export async function loadReferencePhoto(owner, type, client = supabase) {
  const storage = await scopedStorage(owner, client);
  const filename = referencePhotoFilename(type);
  const { data: files, error: listError } = await storage.list(owner, { search: filename, limit: 1 });
  if (listError) throw listError;
  if (!files?.some(file => file.name === filename)) return null;
  const { data, error } = await storage.download(owner + "/" + filename);
  if (error) throw error;
  return data;
}

export async function saveReferencePhoto(owner, type, blob, client = supabase) {
  if (!(blob instanceof Blob) || blob.type !== "image/jpeg" || !blob.size || blob.size > MAX_REFERENCE_PHOTO_SIZE) {
    throw new Error("A foto precisa ser uma imagem de até 2 MB.");
  }
  const storage = await scopedStorage(owner, client);
  const { error } = await storage.upload(owner + "/" + referencePhotoFilename(type), blob, {
    upsert: true, contentType: "image/jpeg", cacheControl: "0",
  });
  if (error) throw error;
}

export async function deleteReferencePhoto(owner, type, client = supabase) {
  const storage = await scopedStorage(owner, client);
  const { error } = await storage.remove([owner + "/" + referencePhotoFilename(type)]);
  if (error) throw error;
}

// Re-encoding also removes location and other original EXIF metadata.
export async function prepareReferencePhoto(file) {
  if (!file || !file.type.startsWith("image/") || file.size > 35 * 1024 * 1024) {
    throw new Error("Escolha uma imagem de até 35 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("Não foi possível abrir a foto. Tente uma imagem JPEG ou PNG."));
      image.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não foi possível preparar a foto.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob || blob.size > MAX_REFERENCE_PHOTO_SIZE) throw new Error("A foto é muito grande. Escolha uma imagem menor.");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}
