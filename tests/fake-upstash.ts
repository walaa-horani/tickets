import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Doc = Record<string, string | number>;
type Filter = Record<string, unknown>;

/**
 * An in-memory stand-in for the Upstash REST API with the few commands this app uses. Its search
 * covers only the operators we send and ignores typos and scores: it does not prove that Upstash accepts them.
 */
export async function startFakeUpstash(port = 0) {
  const store = new Map<string, string>();
  const commands: string[][] = [];
  const indexes = new Map<string, string>();
  const state = { down: false };

  const run = (args: string[]): unknown => {
    commands.push(args);
    const [name = "", key = "", ...rest] = args;
    switch (name.toUpperCase()) {
      case "SET":
        if (rest.some((arg) => String(arg).toUpperCase() === "NX") && store.has(key)) return null;
        store.set(key, rest[0] ?? "");
        return "OK";
      case "MGET":
        return args.slice(1).map((k) => store.get(k) ?? null);
      case "DEL":
        return store.delete(key) ? 1 : 0;
      case "JSON.SET":
        store.set(key, rest[1] ?? "");
        return "OK";
      case "SEARCH.CREATE":
        indexes.set(key, String(args[args.findIndex((arg) => String(arg).toUpperCase() === "PREFIX") + 2]));
        return 1;
      case "SEARCH.QUERY": {
        const prefix = indexes.get(key);
        if (!prefix) return null;
        const filter = JSON.parse(rest[0] ?? "{}") as Filter;
        return [...store]
          .filter(([k]) => k.startsWith(prefix))
          .map(([k, value]) => [k, JSON.parse(value) as Doc] as const)
          .filter(([, doc]) => matches(doc, filter))
          .map(([k, doc]) => [k, "1", [["eventId", doc.eventId]]]);
      }
      default:
        throw new Error(`fake Upstash does not support ${name}`);
    }
  };

  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => (body += chunk.toString()));
    request.on("end", () => {
      if (state.down) {
        response.writeHead(500).end(JSON.stringify({ error: "down" }));
        return;
      }
      const input = JSON.parse(body) as string[] | string[][];
      const reply = (args: string[]) => ({ result: run(args) });
      const batch = request.url?.endsWith("/pipeline");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(batch ? (input as string[][]).map(reply) : reply(input as string[])));
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, store, commands, indexes, state, close: () => server.close() };
}

function matches(doc: Doc, filter: Filter): boolean {
  return Object.entries(filter).every(([field, condition]) => {
    if (field === "$must") return (condition as Filter[]).every((part) => matches(doc, part));
    if (field === "$or") return (condition as Filter[]).some((part) => matches(doc, part));
    const value = String(doc[field]);
    return Object.entries(condition as Filter).every(([operator, operand]) => {
      if (operator === "$boost") return true;
      if (operator === "$eq") return value === operand;
      if (operator === "$gt") return value > String(operand);
      if (operator === "$phrase" || operator === "$fuzzy") {
        const start = (operand as { value: string }).value;
        return value.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).some((word) => word.startsWith(start));
      }
      throw new Error(`fake Upstash does not support ${operator}`);
    });
  });
}
