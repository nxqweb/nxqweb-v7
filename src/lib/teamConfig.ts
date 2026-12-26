// null while staff logins are off (staffConfig.ts): then nothing is asked, and the Team page and its links do not show.
import { staffLoginsOn } from "./staffConfig";
import { supabase } from "./supabaseClient";
import { createTeamApi, type TeamApi } from "./teamApi";

export const teamApi: TeamApi | null = staffLoginsOn && supabase ? createTeamApi(supabase) : null;
