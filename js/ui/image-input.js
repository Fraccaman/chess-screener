// All the ways an image can come in: file picker, camera, drag & drop, paste.
import { $ } from './dom.js';

const isImage = f => f?.type.startsWith('image/');

/** Calls `onImage(blob)` whenever the user provides an image. Returns a function that opens the file picker. */
export function setupImageInput(onImage) {
  const drop = $('#drop');
  const fileInput = $('#file');
  const cameraInput = $('#camera');
  const pickFile = () => fileInput.click();

  for (const input of [fileInput, cameraInput]) {
    input.addEventListener('change', () => {
      const [file] = input.files;
      if (file) onImage(file);
      input.value = ''; // so choosing the same file again still fires
    });
  }
  $('#pick').addEventListener('click', pickFile);
  $('#snap').addEventListener('click', () => cameraInput.click());
  drop.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickFile(); }
  });

  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  // accept drops anywhere on the page, not only on the drop zone
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('over');
    const file = [...(e.dataTransfer?.files ?? [])].find(isImage);
    if (file) onImage(file);
  });

  document.addEventListener('paste', e => {
    if (e.target.closest?.('input, textarea')) return;
    const item = [...(e.clipboardData?.items ?? [])].find(isImage);
    if (item) { e.preventDefault(); onImage(item.getAsFile()); }
  });

  return pickFile;
}
