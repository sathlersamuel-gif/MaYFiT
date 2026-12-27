import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  referencePhotoOwner, referencePhotoFilename, loadReferencePhoto, saveReferencePhoto,
  deleteReferencePhoto, REFERENCE_PHOTO_BUCKET, MAX_REFERENCE_PHOTO_SIZE,
} from "../src/lib/exercise-reference-photos.js";

const alice = "12345678-1234-4234-8234-123456789012";
const bob = "87654321-4321-4321-8321-210987654321";

test("only the authenticated user's own exercise context is eligible", () => {
  assert.equal(referencePhotoOwner(alice, {id: alice, role:"student"}, null), alice);
  assert.equal(referencePhotoOwner(alice, {id: alice, role:"admin"}, alice), alice);
  assert.equal(referencePhotoOwner(alice, {id: alice, role:"admin"}, bob), null);
  assert.equal(referencePhotoOwner(alice, {id: bob}, null), null);
  assert.equal(referencePhotoOwner(null, {id: alice}, null), null);
  assert.equal(referencePhotoOwner("admin", {id:"admin"}, null), null);
});

test("exercise filename is stable, safe, and distinct for different IDs", () => {
  const a = referencePhotoFilename("Leg_Press");
  assert.equal(a, referencePhotoFilename(" leg_press "));
  assert.match(a, /^[a-f0-9]+\.jpg$/);
  assert.notEqual(a, referencePhotoFilename("Leg_Extensions"));
  assert.match(referencePhotoFilename("../foo/ã"), /^[a-f0-9]+\.jpg$/);
  assert.throws(() => referencePhotoFilename(""));
});

function mockClient() {
  const files = new Map();
  const calls = [];
  const storage = {
    async list(owner, {search}) { calls.push("list"); return {data: files.has(owner+"/"+search) ? [{name:search}]:[]}; },
    async download(path) { calls.push("download"); return {data: files.get(path)}; },
    async upload(path, blob, opts) { calls.push("upload"); assert.equal(opts.upsert, true); files.set(path,blob);return {}; },
    async remove(paths) { calls.push("remove"); paths.forEach(p=>files.delete(p)); return {}; },
  };
  const client = { auth:{async getSession(){return {data:{session:{user:{id:alice}}}};}}, storage:{from(bucket){assert.equal(bucket,REFERENCE_PHOTO_BUCKET);return storage;}} };
  let selected = null;
  globalThis.sessionStorage = {getItem(k){return k==="mayfit_user"?JSON.stringify({id:alice}):selected;}};
  return {client,files,calls,select(id){selected=id;}};
}

test("upload, replace, persist, remove and isolate photos per exercise", async () => {
  const {client,files,calls,select} = mockClient();
  const first = new Blob(["image1"], {type:"image/jpeg"});
  const second = new Blob(["image2"], {type:"image/jpeg"});
  assert.equal(await loadReferencePhoto(alice,"Leg_Press",client),null);
  await saveReferencePhoto(alice,"Leg_Press",first,client);
  assert.equal(await loadReferencePhoto(alice,"Leg_Press",client),first);
  assert.equal(await loadReferencePhoto(alice,"Leg_Extensions",client),null);
  await saveReferencePhoto(alice,"Leg_Press",second,client);
  assert.equal(await loadReferencePhoto(alice,"Leg_Press",client),second);
  assert.equal(files.size,1);
  select(bob);
  await assert.rejects(loadReferencePhoto(alice,"Leg_Press",client),/própria conta/);
  await assert.rejects(deleteReferencePhoto(bob,"Leg_Press",client),/própria conta/);
  select(null);
  await deleteReferencePhoto(alice,"Leg_Press",client);
  assert.equal(await loadReferencePhoto(alice,"Leg_Press",client),null);
  assert.equal(files.size,0);
  assert.ok(calls.includes("upload") && calls.includes("remove"));
});

test("reject non-JPEG and oversized upload",async()=>{
  const {client,files} = mockClient();
  await assert.rejects(saveReferencePhoto(alice,"Leg_Press",new Blob(["x"],{type:"text/plain"}),client),/2 MB/);
  await assert.rejects(saveReferencePhoto(alice,"Leg_Press",new Blob([new Uint8Array(MAX_REFERENCE_PHOTO_SIZE+1)],{type:"image/jpeg"}),client),/2 MB/);
  assert.equal(files.size,0);
});

test("private bucket migration restricts all object operations to authenticated owner",()=>{
  const sql=readFileSync(new URL("../supabase/005_exercise_reference_photos.sql",import.meta.url),"utf8");
  assert.match(sql, /'exercise-reference-photos', 'exercise-reference-photos', false/);
  assert.equal((sql.match(/to authenticated/g)||[]).length,4);
  assert.equal((sql.match(/\(select auth.uid\(\)\)::text/g)||[]).length,5);
  assert.doesNotMatch(sql,/is_admin\(\)/);
});

test("exercise catalogue has personal photo action independent of add, remove and rename", () => {
  const source=readFileSync(new URL("../src/student-exercise-manager-fast.js",import.meta.url),"utf8");
  assert.match(source,/class="mse-photo-reference"/);
  assert.match(source,/showCatalogPhotoEditor\(row, modal, images\)/);
  assert.match(source,/data-action=/);
  const editor=readFileSync(new URL("../src/exercise-reference-photo.jsx",import.meta.url),"utf8");
  assert.match(editor,/capture="environment"/);
  assert.match(editor,/Fotos originais/);
  assert.match(editor,/Remover minha foto/);
});

test("restored workout retains the original series, repetitions, pause and timer controls", () => {
  const source=readFileSync(new URL("../src/main.jsx",import.meta.url),"utf8");
  const workout=source.slice(source.indexOf("function Workout("),source.indexOf("function Admin("));
  assert.match(workout,/className="workout-screen"/);
  assert.match(workout,/className="sheet"/);
  assert.match(workout,/Séries/);
  assert.match(workout,/Reps/);
  assert.match(workout,/Tempo \(s\)/);
  assert.match(workout,/remainingSets/);
  assert.match(workout,/pauseValue\(\), "pause", activeId/);
  assert.match(workout,/complete-button/);
  assert.match(workout,/time-button/);
  assert.match(workout,/Finalizar e salvar treino/);
  assert.match(workout,/<ExercisePhoto exercise=\{e\}/);
  assert.doesNotMatch(workout,/mayfit-focus-view/);
  const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  assert.match(html,/TEMPO DE PAUSA/);
  assert.match(html,/mayfit-pause-seconds|mayfit_pause_seconds/);
});

test("camera and gallery use accessible native file inputs and do not wait for previous-photo download", () => {
  const source=readFileSync(new URL("../src/exercise-reference-photo.jsx", import.meta.url), "utf8");
  const css=readFileSync(new URL("../src/exercise-reference-photo.css", import.meta.url), "utf8");
  assert.match(source,/aria-label="Tirar foto" accept="image\/\*" capture="environment"/);
  assert.match(source,/aria-label="Escolher da galeria" accept="image\/\*" disabled=/);
  assert.doesNotMatch(source,/camera\.current\?\.click|gallery\.current\?\.click/);
  assert.match(source,/setAuthStatus\("ready"\);[\s\S]*?await loadReferencePhoto/);
  assert.match(source,/Você está no modo Ver aluno/);
  assert.match(css,/\.mayfit-native-file input\[type=file\]/);
});

test("photo editor visibly confirms a persisted photo and keeps return controls available", () => {
  const source=readFileSync(new URL("../src/exercise-reference-photo.jsx", import.meta.url), "utf8");
  const css=readFileSync(new URL("../src/exercise-reference-photo.css", import.meta.url), "utf8");
  assert.match(source,/await saveReferencePhoto[\s\S]*?setPhoto/);
  assert.match(source,/Foto salva na sua conta/);
  assert.match(source,/Salvar e voltar/);
  assert.match(source,/← Voltar/);
  assert.match(source,/if \(busyRef.current\) return; setZoom/);
  assert.match(source,/disabled=\{busy \|\| !!error\}/);
  assert.match(css,/\.mayfit-reference-content\{[^}]*overflow-y:auto/);
  assert.match(css,/\.mayfit-reference-footer\{flex:0 0 auto/);
});
