import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';

// Opens a native "Save As" dialog and writes bytes to wherever the user picks.
// Resolves to whether a file was written, so callers record an export only when one
// really happened: false means the user canceled, and a failed write rejects.
//
// The capability guardrail described on downloadAttachment applies here too: writeFile
// must only ever receive a path that came back from save() itself.
export async function saveFileAs(suggestedName: string, bytes: Uint8Array): Promise<boolean> {
  const path = await save({ defaultPath: suggestedName });
  if (!path) return false;

  await writeFile(path, bytes);
  return true;
}
