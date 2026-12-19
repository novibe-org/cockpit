import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { type Change, ChangeSchema } from "../../plan";
import type { Env } from "../env";
import { changed, planOf } from "../plan";
import { readerWith } from "../reading";
import type { Granted } from "./authorization";

const told = (text: string) => ({ content: [{ type: "text" as const, text }] });
const refused = (text: string) => ({ ...told(text), isError: true });

function roadmapTools(env: Env, granted: Granted): McpServer {
  const server = new McpServer({ name: "NoVibe cockpit", version: "1.0.0" });
  const repository = z
    .string()
    .optional()
    .describe("owner/name; the first repository the NoVibe app grants you when left out");

  const roadmapOf = async (asked: string | undefined) => {
    const reading = await readerWith(env, granted.token, asked, "refused");
    if ("answer" in reading) return { refused: await reading.answer.text() };
    const repository = reading.reader.repository;
    const plan = await planOf(env.PLAN, repository);
    const epics = plan.epics.map(({ title, features }) => ({ title, features }));
    return { repository, ids: plan.epics, roadmap: JSON.stringify({ repository, epics }) };
  };

  // the same checks as a change from the page, then the same rules
  const changedBy = async (repository: string, change: Change) => {
    const checked = ChangeSchema.safeParse(change);
    if (!checked.success) return { refused: checked.error.issues[0]?.message ?? "not a change" };
    return changed(env.PLAN, repository, checked.data);
  };

  server.registerTool(
    "roadmap",
    {
      description: "The roadmap: the epics in order, each with the ids of its features in order.",
      inputSchema: { repository },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      return "refused" in read ? refused(read.refused ?? "") : told(read.roadmap);
    },
  );

  server.registerTool(
    "start_epic",
    {
      description: "Start an epic, at the end of the roadmap. Answers the roadmap as changed.",
      inputSchema: { title: z.string().describe("the epic's title, its own"), repository },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      if ("refused" in read) return refused(read.refused ?? "");
      const answer = await changedBy(read.repository, {
        change: "start",
        title: args.title,
      });
      if ("refused" in answer) return refused(answer.refused);
      return told((await roadmapOf(read.repository)).roadmap ?? "");
    },
  );

  server.registerTool(
    "put_feature_into_epic",
    {
      description:
        "Put a feature, by the id in its @id tag, into an epic: at its end, or before another of its features. It leaves any epic it was in. Answers the roadmap as changed.",
      inputSchema: {
        feature: z.string().describe("the feature's id"),
        epic: z.string().describe("the epic's title"),
        before: z.string().optional().describe("the id of a feature in that epic"),
        repository,
      },
    },
    async (args) => {
      const read = await roadmapOf(args.repository);
      if ("refused" in read) return refused(read.refused ?? "");
      const epic = read.ids?.find(({ title }) => title.toLowerCase() === args.epic.toLowerCase());
      if (!epic) return refused(`there is no epic "${args.epic}"`);
      const answer = await changedBy(read.repository, {
        change: "pick",
        feature: args.feature,
        epic: epic.id,
        before: args.before,
      });
      if ("refused" in answer) return refused(answer.refused);
      return told((await roadmapOf(read.repository)).roadmap ?? "");
    },
  );
  return server;
}

export const roadmapServer = {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const granted = (context as ExecutionContext & { props: Granted }).props;
    const server = roadmapTools(env, granted);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};
