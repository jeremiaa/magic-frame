import "server-only";
import { getAppSettings } from "@/lib/settings/store";
import { HaConnection } from "./connection";

/**
 * Die Verbindung zu Home Assistant als Prozess-Singleton auf
 * `global.__haBroadcaster`, damit sie Hot-Reload in Next.js Dev und
 * API-Route-Re-Imports überlebt. Was sie tut, steht in connection.ts.
 */
export function getBroadcaster(): HaConnection {
  const g = global as any;
  if (!g.__haBroadcaster) {
    g.__haBroadcaster = new HaConnection(getAppSettings);
  }
  return g.__haBroadcaster as HaConnection;
}
