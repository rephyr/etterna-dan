// A folder the visitor gave, by drop, by folder picker or by <input webkitdirectory>.
// Files are only opened when they are needed: an Etterna folder is often 100 GB.

export interface Folder {
  name: string;
  list(path: string): Promise<{ name: string; dir: boolean }[]>;
  file(path: string): Promise<File | null>;
}

const parts = (path: string) => path.split("/").filter(Boolean);

export function fromEntry(root: FileSystemDirectoryEntry): Folder {
  const dir = (path: string) => new Promise<FileSystemDirectoryEntry | null>((done) =>
    path ? root.getDirectory(path, {}, (e) => done(e as FileSystemDirectoryEntry), () => done(null)) : done(root));
  return {
    name: root.name,
    async list(path) {
      const reader = (await dir(path))?.createReader();
      const out: { name: string; dir: boolean }[] = [];
      while (reader) {
        const some = await new Promise<FileSystemEntry[]>((done) => reader.readEntries(done, () => done([])));
        if (!some.length) break;
        out.push(...some.map((e) => ({ name: e.name, dir: e.isDirectory })));
      }
      return out;
    },
    file: (path) => new Promise((done) => root.getFile(path, {}, (e) => (e as FileSystemFileEntry).file(done, () => done(null)), () => done(null))),
  };
}

type Listed = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };

export function fromHandle(root: FileSystemDirectoryHandle): Folder {
  const dir = async (path: string[]) => {
    let at = root;
    for (const p of path) at = await at.getDirectoryHandle(p);
    return at as Listed;
  };
  return {
    name: root.name,
    async list(path) {
      const out: { name: string; dir: boolean }[] = [];
      try { for await (const [name, h] of (await dir(parts(path))).entries()) out.push({ name, dir: h.kind === "directory" }); } catch { /* not there */ }
      return out;
    },
    async file(path) {
      const p = parts(path);
      try { return await (await (await dir(p.slice(0, -1))).getFileHandle(p[p.length - 1])).getFile(); } catch { return null; }
    },
  };
}

export function fromFiles(files: Iterable<File>): Folder {
  const all = new Map<string, File>();
  const dirs = new Map<string, Map<string, boolean>>();
  let name = "";
  for (const f of files) {
    const [root, ...p] = parts(f.webkitRelativePath || f.name);
    name = root;
    all.set(p.join("/"), f);
    for (let i = 0; i < p.length; i++) {
      const at = p.slice(0, i).join("/");
      if (!dirs.has(at)) dirs.set(at, new Map());
      dirs.get(at)!.set(p[i], i < p.length - 1);
    }
  }
  return {
    name,
    list: async (path) => [...(dirs.get(parts(path).join("/")) ?? [])].map(([name, dir]) => ({ name, dir })),
    file: async (path) => all.get(parts(path).join("/")) ?? null,
  };
}

export interface Found {
  profiles: { id: string; file: File }[];
  replays: ((id: string) => Promise<File | null>) | null;
  songs: { packs(): Promise<string[]>; charts(pack: string): AsyncGenerator<File> } | null;
}

/** Finds the scores, replays and songs in an Etterna folder, or in its Save, LocalProfiles, profile or Songs folder */
export async function explore(folder: Folder): Promise<Found> {
  const top = new Set((await folder.list("")).filter((e) => e.dir).map((e) => e.name));
  const join = (...p: string[]) => p.filter(Boolean).join("/");
  const save = top.has("Save") ? "Save" : "";

  const profiles: Found["profiles"] = [];
  const own = await folder.file("Etterna.xml");
  if (own) profiles.push({ id: folder.name, file: own });
  else {
    const at = top.has("Save") || top.has("LocalProfiles") ? join(save, "LocalProfiles") : "";
    if (folder.name.toLowerCase() !== "songs") {
      for (const e of await folder.list(at)) {
        const file = e.dir && (at || /^\d+$/.test(e.name)) ? await folder.file(join(at, e.name, "Etterna.xml")) : null;
        if (file) profiles.push({ id: e.name, file });
      }
    }
  }
  profiles.sort((a, b) => b.file.size - a.file.size);

  const hasReplays = save ? (await folder.list("Save")).some((e) => e.name === "ReplaysV2") : top.has("ReplaysV2");
  const songs = top.has("Songs") ? "Songs" : folder.name.toLowerCase() === "songs" ? "" : null;
  return {
    profiles,
    replays: hasReplays ? (id) => folder.file(join(save, "ReplaysV2", id)) : null,
    songs: songs == null ? null : {
      packs: async () => (await folder.list(songs)).filter((e) => e.dir).map((e) => e.name),
      async *charts(pack) {
        for (const song of await folder.list(join(songs, pack))) {
          if (!song.dir) continue;
          for (const f of await folder.list(join(songs, pack, song.name))) {
            const file = /\.(sm|ssc)$/i.test(f.name) ? await folder.file(join(songs, pack, song.name, f.name)) : null;
            if (file) yield file;
          }
        }
      },
    },
  };
}
