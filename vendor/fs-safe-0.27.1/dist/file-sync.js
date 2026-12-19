import fs from "node:fs";
export function syncFile(handle) {
    return typeof handle === "number"
        ? new Promise((resolve, reject) => fs.fsync(handle, error => error ? reject(error) : resolve()))
        : handle.sync();
}
export async function syncFileBestEffort(handle) {
    try {
        await syncFile(handle);
    }
    catch (error) {
        if (error?.code !== "EPERM")
            throw error;
    }
}
export function syncFileBestEffortSync(fd, fsModule = fs) {
    try {
        fsModule.fsyncSync(fd);
    }
    catch (error) {
        if (error?.code !== "EPERM")
            throw error;
    }
}
