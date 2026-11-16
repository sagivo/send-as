import type { Session } from "./auth";

export type AppEnv = {
  Bindings: CloudflareBindings;
  Variables: {
    user: Session["user"] | null;
    session: Session["session"] | null;
  };
};

export type AuthedEnv = AppEnv & {
  Variables: { user: Session["user"]; session: Session["session"] };
};
