import { randomUUID } from "node:crypto";
import {
  closeOpenedPrivateFile,
  createExclusivePrivateFile,
  openExistingPrivateFile,
  privateFileExists,
  readOpenedPrivateFile,
  removePrivateFileIfIdentityMatches,
  renamePrivateFile,
  revalidateOpenedPrivateFile,
  syncOpenedPrivateFile,
  syncPrivateContainingDirectory,
  writeOpenedPrivateFile,
  PrivateStateUnavailableError,
  type OpenedPrivateFile,
  type PrivateFileIdentity,
  type PrivateStateRoot,
} from "./database.js";

/** Returns whether two validated file identities name the same device and inode. */
function identitiesMatch(left: PrivateFileIdentity, right: PrivateFileIdentity): boolean {
  return left.device === right.device && left.inode === right.inode;
}

/** Builds a bounded exclusive temporary name in the destination's existing private directory. */
function temporaryComponents(destinationComponents: readonly string[]): readonly string[] {
  const parent = destinationComponents.slice(0, -1);
  return [...parent, `tmp-${randomUUID()}`];
}

/** Closes a held descriptor during failure cleanup without replacing the controlling error. */
function closeDuringCleanup(file: OpenedPrivateFile | undefined): void {
  if (file === undefined) {
    return;
  }
  try {
    closeOpenedPrivateFile(file);
  } catch {
    // The original unavailable result remains controlling.
  }
}

/**
 * Durably replaces one private file through a same-directory exclusive temporary.
 *
 * This detects replacement at explicit checkpoints and does not claim containment of a hostile
 * same-user process racing between those checkpoints.
 */
export function atomicReplacePrivateFile(
  root: PrivateStateRoot,
  destinationComponents: readonly string[],
  bytes: Uint8Array,
): void {
  const expectedBytes = Buffer.from(bytes);
  const temporary = temporaryComponents(destinationComponents);
  let temporaryFile: OpenedPrivateFile | undefined;
  let temporaryClosed = false;

  try {
    temporaryFile = createExclusivePrivateFile(root, temporary);
    writeOpenedPrivateFile(temporaryFile, expectedBytes);
    syncOpenedPrivateFile(temporaryFile);
    syncPrivateContainingDirectory(root, temporary);

    if (privateFileExists(root, destinationComponents)) {
      const existing = openExistingPrivateFile(root, destinationComponents);
      try {
        revalidateOpenedPrivateFile(existing);
      } finally {
        closeOpenedPrivateFile(existing);
      }
    }

    closeOpenedPrivateFile(temporaryFile);
    temporaryClosed = true;
    renamePrivateFile(root, temporary, destinationComponents, temporaryFile.identity);
    syncPrivateContainingDirectory(root, destinationComponents);

    const destination = openExistingPrivateFile(root, destinationComponents);
    try {
      if (!identitiesMatch(destination.identity, temporaryFile.identity)) {
        throw new PrivateStateUnavailableError("atomic destination identity mismatch");
      }
      const persistedBytes = readOpenedPrivateFile(destination, expectedBytes.byteLength);
      if (!Buffer.from(persistedBytes).equals(expectedBytes)) {
        throw new PrivateStateUnavailableError("atomic destination bytes mismatch");
      }
      revalidateOpenedPrivateFile(destination);
    } finally {
      closeOpenedPrivateFile(destination);
    }
  } catch (error) {
    if (!temporaryClosed) {
      closeDuringCleanup(temporaryFile);
    }
    if (temporaryFile !== undefined) {
      try {
        removePrivateFileIfIdentityMatches(root, temporary, temporaryFile.identity);
      } catch {
        // The original unavailable result remains controlling.
      }
    }
    throw error;
  }
}

/** Reads one validated private file byte-for-byte through its held descriptor. */
export function readPrivateFile(
  root: PrivateStateRoot,
  components: readonly string[],
  maximumBytes: number,
): Uint8Array {
  const file = openExistingPrivateFile(root, components);
  try {
    const bytes = readOpenedPrivateFile(file, maximumBytes);
    revalidateOpenedPrivateFile(file);
    return bytes;
  } finally {
    closeOpenedPrivateFile(file);
  }
}
