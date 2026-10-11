// The client's view of the Tug of War engine.
//
// A re-export, not a copy — same treatment as src/lib/dailySpin.ts: the odds
// the stake buttons and the info panel show are only honest if they come from
// the code the server settles with.
//
// NOTHING here is authoritative. Every stake and pull is resolved by
// supabase/functions/tug-of-war/index.ts.

export * from "../../supabase/functions/tug-of-war/engine.ts";
