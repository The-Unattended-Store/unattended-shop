/**
 * Settings that were renamed when the download product stopped being called
 * "the kit". The current name is read first; the name it had before is still
 * read, so a setting already at the host keeps working.
 */
type Env = Record<string, string | undefined>;

export const RENAMED = {
  DIGITAL_SALES: "KIT_SALES",
  DIGITAL_LICENCE_SECRET: "KIT_LICENCE_SECRET",
  DIGITAL_FILE_URL: "KIT_FILE_URL",
  DIGITAL_FILE_TOKEN: "KIT_FILE_TOKEN",
  DIGITAL_DELIVERY_EMAIL: "KIT_DELIVERY_EMAIL",
  RESEND_DIGITAL_SEGMENT_ID: "RESEND_KIT_SEGMENT_ID",
} as const;
export type Renamed = keyof typeof RENAMED;

/** The setting's value under its current name, or under its older one. */
export const setting = (env: Env, name: Renamed): string | undefined =>
  env[name]?.trim() ? env[name] : env[RENAMED[name]];

/** "DIGITAL_SALES (or KIT_SALES)", for a message that tells someone what to set. */
export const settingName = (name: Renamed) => `${name} (or ${RENAMED[name]})`;
