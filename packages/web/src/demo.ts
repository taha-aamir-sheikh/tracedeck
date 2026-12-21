import { BASE } from "./router.js";

/** What the server answered for each API path, recorded from made-up logs when the demo was built. */
type Recorded = Readonly<Record<string, unknown>>;

let recorded: Promise<Recorded> | null = null;

const load = async (path: string): Promise<unknown> => {
  const response = await fetch(`${BASE}/demo/${path}`);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${path} gave ${response.status}`);
  return response.json();
};

const data = (): Promise<Recorded> =>
  (recorded ??= load("data.json") as Promise<Recorded>);

interface Listed {
  readonly sessions: readonly { readonly title: string | null }[];
}

/** The recorded answer for an API path, or undefined if there is none. */
export async function demoAnswer(path: string): Promise<unknown> {
  // A recorded replay is whole, so it also answers a request for its first part.
  const replay = /^\/api\/sessions\/([\w-]+)(?:\?part=start)?$/.exec(path)?.[1];
  if (replay !== undefined) return load(`sessions/${replay}.json`);
  const url = new URL(path, location.origin);
  const search = url.searchParams.get("q")?.toLowerCase();
  url.searchParams.delete("q");
  const answer = (await data())[url.pathname + url.search];
  if (search === undefined || answer === undefined) return answer;
  // shortcut: the demo searches titles only, the server also searches prompts.
  const { sessions } = answer as Listed;
  return {
    ...answer,
    sessions: sessions.filter(({ title }) =>
      title?.toLowerCase().includes(search),
    ),
  };
}

/** The sessions that were running when the demo was recorded. */
export const demoRunning = async (): Promise<unknown> => (await data())["live"];
