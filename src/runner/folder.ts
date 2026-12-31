import { homedir } from "node:os";
import { join } from "node:path";

export const t3Folder = () => process.env.T3_FOLDER ?? join(homedir(), ".t3/userdata");
