import { existsSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/**
 * The image library (sharp) comes as a small loader and one large native
 * file, libvips. Next.js follows imports to decide what a server function
 * ships with, and it finds the loader but not the native file, so the
 * library fails to load once deployed while it works on every developer's
 * machine. These are the paths of the missing file, for
 * `outputFileTracingIncludes`, relative to the app and always of the version
 * the app has installed. None on a system that has no Linux build.
 *
 * @param {string} appDirectory
 * @returns {string[]}
 */
export function imageLibraryFiles(appDirectory) {
  const scope = join(
    dirname(realpathSync(join(appDirectory, "node_modules/sharp"))),
    "@img",
  );
  return readdirSync(scope)
    .filter((name) => name.startsWith("sharp-libvips-linux"))
    .flatMap((name) => {
      const lib = join(realpathSync(join(scope, name)), "lib");
      if (!existsSync(lib)) return [];
      return readdirSync(lib)
        .filter((file) => file.includes(".so"))
        .map((file) => relative(appDirectory, join(lib, file)));
    });
}
