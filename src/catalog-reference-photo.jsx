import React from "react";
import { createRoot } from "react-dom/client";
import { ExerciseReferencePhoto } from "./exercise-reference-photo.jsx";
import { authenticatedReferencePhotoOwner, listReferencePhotoNames, loadReferencePhoto, referencePhotoFilename } from "./lib/exercise-reference-photos.js";

// The catalogue belongs to the current student. It must not create public media URLs.
const states = new WeakMap();
function stateFor(modal) {
  if (!states.has(modal)) states.set(modal, { generation: 0, urls: [] });
  return states.get(modal);
}
export function disposeCatalogPhotos(modal) {
  const state = stateFor(modal);
  state.generation++;
  state.urls.forEach(URL.revokeObjectURL);
  state.urls = [];
}
export async function refreshCatalogPhotos(modal) {
  disposeCatalogPhotos(modal);
  const state = stateFor(modal), generation = state.generation;
  try {
    const owner = await authenticatedReferencePhotoOwner();
    if (!owner || !modal.isConnected || generation !== state.generation) return;
    const names = await listReferencePhotoNames(owner);
    const rows = [...modal.querySelectorAll(".mse-item")];
    for (const row of rows) {
      if (!modal.isConnected || generation !== state.generation) return;
      const type = row.dataset.type;
      if (!type) continue;
      const button = row.querySelector(".mse-photo-reference");
      const thumb = row.querySelector(".mse-thumb");
      if (!names.has(referencePhotoFilename(type))) {
        if (button) button.textContent = "Minha foto";
        if (thumb?.dataset.referencePersonal === "true") {
          delete thumb.dataset.referencePersonal;
          const original = row.dataset.originalImage;
          if (original) thumb.src = original; else thumb.removeAttribute("src");
        }
        continue;
      }
      if (button) button.textContent = "Trocar foto";
      const blob = await loadReferencePhoto(owner, type);
      if (!blob || !row.isConnected || generation !== state.generation) continue;
      const url = URL.createObjectURL(blob);
      state.urls.push(url);
      let image = thumb;
      if (image?.tagName !== "IMG") {
        image = document.createElement("img");
        image.className = "mse-thumb";
        image.dataset.expandImage = "true";
        thumb?.replaceWith(image);
      }
      image.dataset.referencePersonal = "true";
      image.alt = "Minha foto de " + (row.querySelector("strong")?.textContent || "exercício");
      image.src = url;
    }
  } catch { /* catalogue and original images remain usable even when storage is unavailable */ }
}
let openEditor = null;
export function showCatalogPhotoEditor(row, modal, images) {
  openEditor?.();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (openEditor === close) openEditor = null;
    setTimeout(() => { root.unmount(); host.remove(); }, 0);
  };
  openEditor = close;
  root.render(<ExerciseReferencePhoto standalone
    exercise={{ type: row.dataset.type, name: row.querySelector("strong")?.textContent || "Exercício" }}
    images={images} fallback={images[0]} onClose={close}
    onChange={() => { if (modal.isConnected) refreshCatalogPhotos(modal); }} />);
}
