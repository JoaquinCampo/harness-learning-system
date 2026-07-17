import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
  type BigIntStats,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync, type DatabaseSyncOptions } from "node:sqlite";

const PRIVATE_DIRECTORY_MODE = 0o700n;
const PRIVATE_FILE_MODE = 0o600n;
const PERMISSION_MASK = 0o777n;
const GROUP_OR_WORLD_WRITE_MASK = 0o022n;
const PRIVATE_STATE_DIRECTORY_NAME = "harness-learning";
const SAFE_COMPONENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

interface OpenFlagSet {
  readonly readOnly: number | undefined;
  readonly readWrite: number | undefined;
  readonly create: number | undefined;
  readonly exclusive: number | undefined;
  readonly noFollow: number | undefined;
  readonly directory: number | undefined;
}

interface PrivateFileOperations {
  readonly closeSync: typeof closeSync;
  readonly fstatSync: typeof fstatSync;
  readonly fsyncSync: typeof fsyncSync;
  readonly lstatSync: typeof lstatSync;
  readonly mkdirSync: typeof mkdirSync;
  readonly openSync: typeof openSync;
  readonly readSync: typeof readSync;
  readonly realpathSync: typeof realpathSync;
  readonly renameSync: typeof renameSync;
  readonly unlinkSync: typeof unlinkSync;
  readonly writeSync: typeof writeSync;
}

interface DirectorySyncContext {
  readonly expectedUid: number;
  readonly exactPrivateMode: boolean;
  readonly flags: OpenFlagSet;
  readonly operations: PrivateFileOperations;
}

export interface PrivateStateRootOptions {
  readonly agentDirectory: string;
  readonly allowTestOverrides?: true;
  readonly testOnlyRootOverride?: string;
  readonly testOnlyExpectedUid?: number;
  readonly testOnlyFlags?: Partial<OpenFlagSet>;
  readonly testOnlyOperations?: Partial<PrivateFileOperations>;
}

export interface PrivateStateRoot {
  readonly path: string;
  readonly expectedUid: number;
  readonly flags: Readonly<OpenFlagSet>;
  readonly operations: Readonly<PrivateFileOperations>;
}

export interface PrivateFileIdentity {
  readonly device: bigint;
  readonly inode: bigint;
}

export interface OpenedPrivateFile {
  readonly descriptor: number;
  readonly path: string;
  readonly identity: PrivateFileIdentity;
  readonly root: PrivateStateRoot;
}

export type PrivateDatabaseFactory = (path: string, options: DatabaseSyncOptions) => DatabaseSync;

export interface OpenPrivateDatabaseOptions {
  readonly mode: "create" | "open-existing";
  readonly allowTestOverrides?: true;
  readonly testOnlyDatabaseFactory?: PrivateDatabaseFactory;
}

export interface OpenedPrivateDatabase {
  readonly database: DatabaseSync;
  readonly path: string;
  readonly identity: PrivateFileIdentity;
  readonly created: boolean;
  /** Revalidates the held main-file descriptor and pathname identity. */
  revalidate(): void;
  /** Revalidates, fsyncs, and revalidates the held main-file descriptor. */
  syncMainFile(): void;
  /** Closes SQLite and the held main-file descriptor; repeated calls are harmless. */
  close(): void;
}

/** Signals that trusted state operations must remain unavailable rather than weakening checks. */
export class PrivateStateUnavailableError extends Error {
  public readonly cause: unknown;

  /** Creates a bounded unavailable-state error while retaining the local cause for diagnostics. */
  public constructor(operation: string, cause?: unknown) {
    super(`private state unavailable: ${operation}`);
    this.name = "PrivateStateUnavailableError";
    this.cause = cause;
  }
}

const DEFAULT_FLAGS: OpenFlagSet = {
  readOnly: constants.O_RDONLY,
  readWrite: constants.O_RDWR,
  create: constants.O_CREAT,
  exclusive: constants.O_EXCL,
  noFollow: constants.O_NOFOLLOW,
  directory: constants.O_DIRECTORY,
};

const LOCKED_DATABASE_OPTIONS: Readonly<DatabaseSyncOptions> = {
  open: false,
  readOnly: false,
  enableDoubleQuotedStringLiterals: false,
  allowExtension: false,
  timeout: 25,
  readBigInts: false,
  returnArrays: false,
  allowBareNamedParameters: false,
  allowUnknownNamedParameters: false,
  defensive: true,
};

/** Opens a SQLite database with the locked private-state constructor options. */
const DEFAULT_DATABASE_FACTORY: PrivateDatabaseFactory = (path, options) =>
  new DatabaseSync(path, options);

const DEFAULT_OPERATIONS: PrivateFileOperations = {
  closeSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
};

/** Converts any filesystem or validation failure into the single fail-closed unavailable state. */
function unavailable(operation: string, cause?: unknown): never {
  if (cause instanceof PrivateStateUnavailableError) {
    throw cause;
  }
  throw new PrivateStateUnavailableError(operation, cause);
}

/** Returns the errno code carried by a Node filesystem error, when present. */
function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as NodeJS.ErrnoException).code)
    : undefined;
}

/** Returns whether a path is absent without treating other filesystem failures as absence. */
function pathIsAbsent(path: string, operations: PrivateFileOperations): boolean {
  try {
    operations.lstatSync(path);
    return false;
  } catch (error) {
    if (errorCode(error) === "ENOENT") {
      return true;
    }
    unavailable("inspect path existence", error);
  }
}

/** Requires all finite open flags needed by safe private-state operations. */
function validateRequiredFlags(flags: OpenFlagSet): void {
  for (const value of [
    flags.readOnly,
    flags.readWrite,
    flags.create,
    flags.exclusive,
    flags.noFollow,
    flags.directory,
  ]) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
      unavailable("required filesystem flag unsupported");
    }
  }
  for (const requiredNonzero of [
    flags.readWrite,
    flags.create,
    flags.exclusive,
    flags.noFollow,
    flags.directory,
  ]) {
    if (requiredNonzero === 0) {
      unavailable("required filesystem flag unsupported");
    }
  }
}

/** Returns the current numeric UID or makes private state unavailable on unsupported platforms. */
function currentUid(): number {
  if (typeof process.getuid !== "function") {
    unavailable("current uid unsupported");
  }
  return process.getuid();
}

/** Validates a directory object without following its final component. */
function validateDirectoryStats(
  stats: BigIntStats,
  expectedUid: number,
  exactPrivateMode: boolean,
): void {
  if (
    stats.isSymbolicLink() ||
    !stats.isDirectory() ||
    stats.uid !== BigInt(expectedUid) ||
    (exactPrivateMode
      ? (stats.mode & PERMISSION_MASK) !== PRIVATE_DIRECTORY_MODE
      : (stats.mode & GROUP_OR_WORLD_WRITE_MASK) !== 0n)
  ) {
    unavailable("unsafe private directory");
  }
}

/** Validates one directory with lstat and realpath, returning its canonical absolute path. */
function validateDirectory(
  path: string,
  expectedUid: number,
  exactPrivateMode: boolean,
  operations: PrivateFileOperations,
): string {
  try {
    const stats = operations.lstatSync(path, { bigint: true });
    validateDirectoryStats(stats, expectedUid, exactPrivateMode);
    const canonicalPath = operations.realpathSync(path);
    const canonicalStats = operations.lstatSync(canonicalPath, { bigint: true });
    validateDirectoryStats(canonicalStats, expectedUid, exactPrivateMode);
    if (stats.dev !== canonicalStats.dev || stats.ino !== canonicalStats.ino) {
      unavailable("directory identity changed during validation");
    }
    return resolve(canonicalPath);
  } catch (error) {
    unavailable("validate private directory", error);
  }
}

/** Opens, validates, fsyncs, and closes one directory without following its final component. */
function syncDirectoryPath(path: string, context: DirectorySyncContext): void {
  const { exactPrivateMode, expectedUid, flags, operations } = context;
  validateRequiredFlags(flags);
  let descriptor: number | undefined;
  try {
    descriptor = operations.openSync(
      path,
      (flags.readOnly as number) | (flags.directory as number) | (flags.noFollow as number),
    );
    validateDirectoryStats(
      operations.fstatSync(descriptor, { bigint: true }),
      expectedUid,
      exactPrivateMode,
    );
    operations.fsyncSync(descriptor);
  } catch (error) {
    unavailable("fsync private directory", error);
  } finally {
    if (descriptor !== undefined) {
      try {
        operations.closeSync(descriptor);
      } catch (error) {
        unavailable("close private directory", error);
      }
    }
  }
}

/** Rejects test-only dependency or path overrides unless the caller opts in explicitly. */
function validateTestOverrides(options: PrivateStateRootOptions): void {
  const usesOverride =
    options.testOnlyRootOverride !== undefined ||
    options.testOnlyExpectedUid !== undefined ||
    options.testOnlyFlags !== undefined ||
    options.testOnlyOperations !== undefined;
  if (usesOverride && options.allowTestOverrides !== true) {
    unavailable("test override not explicitly enabled");
  }
}

/** Creates or validates the exact 0700 private state root beneath the supported agent directory. */
export function initializePrivateStateRoot(options: PrivateStateRootOptions): PrivateStateRoot {
  try {
    validateTestOverrides(options);
    if (!isAbsolute(options.agentDirectory)) {
      unavailable("agent directory must be absolute");
    }

    const operations: PrivateFileOperations = {
      ...DEFAULT_OPERATIONS,
      ...options.testOnlyOperations,
    };
    const flags: OpenFlagSet = { ...DEFAULT_FLAGS, ...options.testOnlyFlags };
    validateRequiredFlags(flags);
    const expectedUid = options.testOnlyExpectedUid ?? currentUid();

    const requestedParent =
      options.testOnlyRootOverride === undefined
        ? options.agentDirectory
        : dirname(options.testOnlyRootOverride);
    if (!isAbsolute(requestedParent)) {
      unavailable("private root parent must be absolute");
    }
    const canonicalParent = validateDirectory(requestedParent, expectedUid, false, operations);
    const requestedRoot =
      options.testOnlyRootOverride === undefined
        ? join(canonicalParent, PRIVATE_STATE_DIRECTORY_NAME)
        : join(canonicalParent, basename(options.testOnlyRootOverride));

    if (pathIsAbsent(requestedRoot, operations)) {
      try {
        operations.mkdirSync(requestedRoot, { mode: Number(PRIVATE_DIRECTORY_MODE) });
      } catch (error) {
        if (errorCode(error) !== "EEXIST") {
          unavailable("create private state root", error);
        }
      }
      syncDirectoryPath(canonicalParent, {
        expectedUid,
        exactPrivateMode: false,
        flags,
        operations,
      });
    }

    const canonicalRoot = validateDirectory(requestedRoot, expectedUid, true, operations);
    if (canonicalRoot !== resolve(requestedRoot)) {
      unavailable("private state root resolved outside requested path");
    }
    return { path: canonicalRoot, expectedUid, flags, operations };
  } catch (error) {
    unavailable("initialize private state root", error);
  }
}

/** Validates one finite relative path component that cannot express traversal or a separator. */
function validatePathComponent(component: string): void {
  if (!SAFE_COMPONENT.test(component) || component === "." || component === "..") {
    unavailable("unsafe private path component");
  }
}

/** Resolves finite components beneath the private root and rejects every containment escape. */
export function resolvePrivatePath(root: PrivateStateRoot, components: readonly string[]): string {
  if (components.length === 0) {
    unavailable("private path requires at least one component");
  }
  for (const component of components) {
    validatePathComponent(component);
  }
  const resolvedPath = resolve(root.path, ...components);
  const relation = relative(root.path, resolvedPath);
  if (
    relation.length === 0 ||
    relation === ".." ||
    relation.startsWith(`..${sep}`) ||
    isAbsolute(relation)
  ) {
    unavailable("private path escaped root");
  }
  return resolvedPath;
}

/** Validates the root and every existing managed parent component with lstat and realpath. */
function validatePrivateParents(root: PrivateStateRoot, components: readonly string[]): string {
  let parent = validateDirectory(root.path, root.expectedUid, true, root.operations);
  for (const component of components.slice(0, -1)) {
    parent = validateDirectory(join(parent, component), root.expectedUid, true, root.operations);
  }
  return parent;
}

/** Creates one or more missing managed directories at exact 0700 after validating each parent. */
export function ensurePrivateDirectory(
  root: PrivateStateRoot,
  components: readonly string[],
): string {
  const destination = resolvePrivatePath(root, components);
  let parent = validateDirectory(root.path, root.expectedUid, true, root.operations);
  for (const component of components) {
    const child = join(parent, component);
    if (pathIsAbsent(child, root.operations)) {
      try {
        root.operations.mkdirSync(child, { mode: Number(PRIVATE_DIRECTORY_MODE) });
      } catch (error) {
        if (errorCode(error) !== "EEXIST") {
          unavailable("create private directory", error);
        }
      }
      syncDirectoryPath(parent, {
        expectedUid: root.expectedUid,
        exactPrivateMode: true,
        flags: root.flags,
        operations: root.operations,
      });
    }
    parent = validateDirectory(child, root.expectedUid, true, root.operations);
  }
  if (parent !== destination) {
    unavailable("private directory resolved outside destination");
  }
  return parent;
}

/** Validates a regular private file's owner, exact mode, and single-link invariant. */
function validateFileStats(stats: BigIntStats, expectedUid: number): void {
  if (
    stats.isSymbolicLink() ||
    !stats.isFile() ||
    stats.uid !== BigInt(expectedUid) ||
    (stats.mode & PERMISSION_MASK) !== PRIVATE_FILE_MODE ||
    stats.nlink !== 1n
  ) {
    unavailable("unsafe private file");
  }
}

/** Converts validated file stats into the stable identity used for opened-object checks. */
function fileIdentity(stats: BigIntStats): PrivateFileIdentity {
  return { device: stats.dev, inode: stats.ino };
}

/** Requires two filesystem identities to name the same device and inode. */
function identitiesMatch(left: PrivateFileIdentity, right: PrivateFileIdentity): boolean {
  return left.device === right.device && left.inode === right.inode;
}

/** Best-effort removes only the inode created by a failed exclusive-create validation. */
function removeFailedExclusiveCreate(
  root: PrivateStateRoot,
  components: readonly string[],
  path: string,
  createdIdentity: PrivateFileIdentity,
): void {
  try {
    validatePrivateParents(root, components);
    const pathStats = root.operations.lstatSync(path, { bigint: true });
    if (!identitiesMatch(createdIdentity, fileIdentity(pathStats))) {
      return;
    }
    root.operations.unlinkSync(path);
    syncPrivateContainingDirectory(root, components);
  } catch {
    // Cleanup is best effort; the original typed unavailable result remains controlling.
  }
}

/** Opens an existing private file without following its final component and validates its inode. */
export function openExistingPrivateFile(
  root: PrivateStateRoot,
  components: readonly string[],
  access: "read" | "read-write" = "read",
): OpenedPrivateFile {
  const path = resolvePrivatePath(root, components);
  validatePrivateParents(root, components);
  validateRequiredFlags(root.flags);
  if (access !== "read" && access !== "read-write") {
    unavailable("unsupported private file access mode");
  }
  let descriptor: number | undefined;
  try {
    const accessFlag = access === "read" ? root.flags.readOnly : root.flags.readWrite;
    descriptor = root.operations.openSync(
      path,
      (accessFlag as number) | (root.flags.noFollow as number),
    );
    const openedStats = root.operations.fstatSync(descriptor, { bigint: true });
    validateFileStats(openedStats, root.expectedUid);
    const pathStats = root.operations.lstatSync(path, { bigint: true });
    validateFileStats(pathStats, root.expectedUid);
    const identity = fileIdentity(openedStats);
    if (!identitiesMatch(identity, fileIdentity(pathStats))) {
      unavailable("opened private file identity mismatch");
    }
    return { descriptor, path, identity, root };
  } catch (error) {
    if (descriptor !== undefined) {
      try {
        root.operations.closeSync(descriptor);
      } catch {
        // The original unavailable result remains controlling.
      }
    }
    unavailable("open existing private file", error);
  }
}

/** Exclusively creates and immediately validates a new 0600 single-link private file. */
export function createExclusivePrivateFile(
  root: PrivateStateRoot,
  components: readonly string[],
): OpenedPrivateFile {
  const path = resolvePrivatePath(root, components);
  validatePrivateParents(root, components);
  validateRequiredFlags(root.flags);
  let descriptor: number | undefined;
  let createdIdentity: PrivateFileIdentity | undefined;
  try {
    descriptor = root.operations.openSync(
      path,
      (root.flags.readWrite as number) |
        (root.flags.create as number) |
        (root.flags.exclusive as number) |
        (root.flags.noFollow as number),
      Number(PRIVATE_FILE_MODE),
    );
    const openedStats = root.operations.fstatSync(descriptor, { bigint: true });
    createdIdentity = fileIdentity(openedStats);
    validateFileStats(openedStats, root.expectedUid);
    const pathStats = root.operations.lstatSync(path, { bigint: true });
    validateFileStats(pathStats, root.expectedUid);
    if (!identitiesMatch(createdIdentity, fileIdentity(pathStats))) {
      unavailable("new private file identity mismatch");
    }
    return { descriptor, path, identity: createdIdentity, root };
  } catch (error) {
    if (descriptor !== undefined && createdIdentity === undefined) {
      try {
        createdIdentity = fileIdentity(root.operations.fstatSync(descriptor, { bigint: true }));
      } catch {
        // Without descriptor identity, pathname cleanup would risk deleting a replacement.
      }
    }
    if (descriptor !== undefined) {
      try {
        root.operations.closeSync(descriptor);
      } catch {
        // The original unavailable result remains controlling.
      }
    }
    if (createdIdentity !== undefined) {
      removeFailedExclusiveCreate(root, components, path, createdIdentity);
    }
    unavailable("create exclusive private file", error);
  }
}

/** Revalidates both the held descriptor and current pathname against the original identity. */
export function revalidateOpenedPrivateFile(file: OpenedPrivateFile): void {
  try {
    const openedStats = file.root.operations.fstatSync(file.descriptor, { bigint: true });
    validateFileStats(openedStats, file.root.expectedUid);
    const pathStats = file.root.operations.lstatSync(file.path, { bigint: true });
    validateFileStats(pathStats, file.root.expectedUid);
    if (
      !identitiesMatch(file.identity, fileIdentity(openedStats)) ||
      !identitiesMatch(file.identity, fileIdentity(pathStats))
    ) {
      unavailable("private file replaced during operation");
    }
  } catch (error) {
    unavailable("revalidate opened private file", error);
  }
}

/** Writes every input byte through the held descriptor without reopening the pathname. */
export function writeOpenedPrivateFile(file: OpenedPrivateFile, bytes: Uint8Array): void {
  try {
    let offset = 0;
    while (offset < bytes.byteLength) {
      const written = file.root.operations.writeSync(
        file.descriptor,
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      );
      if (written <= 0) {
        unavailable("short private file write");
      }
      offset += written;
    }
  } catch (error) {
    unavailable("write private file", error);
  }
}

/** Reads the complete held file up to a caller-supplied byte bound without pathname reopening. */
export function readOpenedPrivateFile(file: OpenedPrivateFile, maximumBytes: number): Uint8Array {
  try {
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
      unavailable("invalid private file read bound");
    }
    const stats = file.root.operations.fstatSync(file.descriptor, { bigint: true });
    validateFileStats(stats, file.root.expectedUid);
    if (stats.size > BigInt(maximumBytes)) {
      unavailable("private file exceeds read bound");
    }
    const bytes = Buffer.alloc(Number(stats.size));
    let offset = 0;
    while (offset < bytes.byteLength) {
      const count = file.root.operations.readSync(
        file.descriptor,
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      );
      if (count <= 0) {
        unavailable("short private file read");
      }
      offset += count;
    }
    return bytes;
  } catch (error) {
    unavailable("read private file", error);
  }
}

/** Fsyncs the held file and then confirms that descriptor and pathname identity still agree. */
export function syncOpenedPrivateFile(file: OpenedPrivateFile): void {
  try {
    file.root.operations.fsyncSync(file.descriptor);
    revalidateOpenedPrivateFile(file);
  } catch (error) {
    unavailable("fsync private file", error);
  }
}

/** Closes one held private file descriptor and reports close failure as unavailable. */
export function closeOpenedPrivateFile(file: OpenedPrivateFile): void {
  try {
    file.root.operations.closeSync(file.descriptor);
  } catch (error) {
    unavailable("close private file", error);
  }
}

/** Fsyncs the validated containing directory for one private destination path. */
export function syncPrivateContainingDirectory(
  root: PrivateStateRoot,
  components: readonly string[],
): void {
  const parent = validatePrivateParents(root, components);
  syncDirectoryPath(parent, {
    expectedUid: root.expectedUid,
    exactPrivateMode: true,
    flags: root.flags,
    operations: root.operations,
  });
}

/** Returns false only for an absent final component after validating every managed parent. */
export function privateFileExists(root: PrivateStateRoot, components: readonly string[]): boolean {
  const path = resolvePrivatePath(root, components);
  validatePrivateParents(root, components);
  return !pathIsAbsent(path, root.operations);
}

/** Atomically renames a validated same-directory source while preserving containment. */
export function renamePrivateFile(
  root: PrivateStateRoot,
  sourceComponents: readonly string[],
  destinationComponents: readonly string[],
  expectedSourceIdentity: PrivateFileIdentity,
): void {
  const sourcePath = resolvePrivatePath(root, sourceComponents);
  const destinationPath = resolvePrivatePath(root, destinationComponents);
  const sourceParent = validatePrivateParents(root, sourceComponents);
  const destinationParent = validatePrivateParents(root, destinationComponents);
  if (sourceParent !== destinationParent) {
    unavailable("private rename must stay in one directory");
  }
  try {
    const sourceStats = root.operations.lstatSync(sourcePath, { bigint: true });
    validateFileStats(sourceStats, root.expectedUid);
    if (!identitiesMatch(expectedSourceIdentity, fileIdentity(sourceStats))) {
      unavailable("private rename source identity mismatch");
    }
    root.operations.renameSync(sourcePath, destinationPath);
  } catch (error) {
    unavailable("atomic private file rename", error);
  }
}

/** Removes a temporary only when its current pathname still identifies the expected inode. */
export function removePrivateFileIfIdentityMatches(
  root: PrivateStateRoot,
  components: readonly string[],
  expectedIdentity: PrivateFileIdentity,
): void {
  const path = resolvePrivatePath(root, components);
  validatePrivateParents(root, components);
  try {
    const stats = root.operations.lstatSync(path, { bigint: true });
    validateFileStats(stats, root.expectedUid);
    if (!identitiesMatch(expectedIdentity, fileIdentity(stats))) {
      unavailable("temporary private file identity mismatch");
    }
    root.operations.unlinkSync(path);
    syncPrivateContainingDirectory(root, components);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") {
      unavailable("remove private temporary", error);
    }
  }
}

/** Closes a possibly unopened SQLite object without weakening the controlling failure. */
function closeDatabaseBestEffort(database: DatabaseSync | undefined): void {
  if (database === undefined) {
    return;
  }
  try {
    database.close();
  } catch {
    // The controlling open or validation failure remains authoritative.
  }
}

/** Removes a failed new database only when its canonical path still has the created identity. */
function cleanupFailedNewDatabase(
  root: PrivateStateRoot,
  components: readonly string[],
  file: OpenedPrivateFile | undefined,
): void {
  if (file === undefined) {
    return;
  }
  try {
    removePrivateFileIfIdentityMatches(root, components, file.identity);
  } catch {
    // Replacement or cleanup failure must not mask the controlling unavailable result.
  }
}

/** Creates or opens one canonical private SQLite file behind a held, revalidated sentinel. */
export function openPrivateDatabase(
  root: PrivateStateRoot,
  components: readonly string[],
  options: OpenPrivateDatabaseOptions,
): OpenedPrivateDatabase {
  if (options.mode !== "create" && options.mode !== "open-existing") {
    unavailable("unsupported private database open mode");
  }
  if (options.testOnlyDatabaseFactory !== undefined && options.allowTestOverrides !== true) {
    unavailable("database test override not explicitly enabled");
  }

  const created = options.mode === "create";
  let sentinel: OpenedPrivateFile | undefined;
  let database: DatabaseSync | undefined;
  try {
    sentinel = created
      ? createExclusivePrivateFile(root, components)
      : openExistingPrivateFile(root, components, "read-write");
    revalidateOpenedPrivateFile(sentinel);

    const databaseFactory = options.testOnlyDatabaseFactory ?? DEFAULT_DATABASE_FACTORY;
    database = databaseFactory(sentinel.path, { ...LOCKED_DATABASE_OPTIONS });
    revalidateOpenedPrivateFile(sentinel);
    database.open();
    revalidateOpenedPrivateFile(sentinel);
    if (database.location() !== sentinel.path) {
      unavailable("SQLite reported an unexpected database path");
    }
    if (created) {
      syncOpenedPrivateFile(sentinel);
      syncPrivateContainingDirectory(root, components);
    }

    const openedDatabase = database;
    const openedSentinel = sentinel;
    let closed = false;

    /** Fails closed when a database operation is attempted after close. */
    function requireOpen(operation: string): void {
      if (closed) {
        unavailable(operation);
      }
    }

    /** Revalidates the held main-file descriptor and pathname identity. */
    function revalidate(): void {
      requireOpen("revalidate closed private database");
      revalidateOpenedPrivateFile(openedSentinel);
    }

    /** Revalidates, fsyncs, and revalidates the held main-file descriptor. */
    function syncMainFile(): void {
      requireOpen("sync closed private database");
      revalidateOpenedPrivateFile(openedSentinel);
      try {
        openedSentinel.root.operations.fsyncSync(openedSentinel.descriptor);
      } catch (error) {
        unavailable("fsync private database main file", error);
      }
      revalidateOpenedPrivateFile(openedSentinel);
    }

    /** Idempotently closes both SQLite and its held sentinel, attempting both on failure. */
    function close(): void {
      if (closed) {
        return;
      }
      closed = true;
      let closeFailure: unknown;
      try {
        openedDatabase.close();
      } catch (error) {
        closeFailure = error;
      }
      try {
        closeOpenedPrivateFile(openedSentinel);
      } catch (error) {
        closeFailure ??= error;
      }
      if (closeFailure !== undefined) {
        unavailable("close private database", closeFailure);
      }
    }

    return {
      database: openedDatabase,
      path: openedSentinel.path,
      identity: openedSentinel.identity,
      created,
      revalidate,
      syncMainFile,
      close,
    };
  } catch (error) {
    closeDatabaseBestEffort(database);
    if (sentinel !== undefined) {
      try {
        closeOpenedPrivateFile(sentinel);
      } catch {
        // The controlling open or validation failure remains authoritative.
      }
    }
    if (created) {
      cleanupFailedNewDatabase(root, components, sentinel);
    }
    unavailable("open private database", error);
  }
}
