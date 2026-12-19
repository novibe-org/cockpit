import { Anchor, Button, Loader, Title } from "@mantine/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Feature, Readable } from "../feature";
import {
  type Change,
  type Plan,
  type Planned,
  type Refused,
  type ToInstall,
  ToInstallSchema,
} from "../plan";
import classes from "./app.module.css";
import { BranchMenu } from "./branches";
import { useDragging } from "./dragging";
import { EpicOf, Epics } from "./epics";
import { type Address, addressOf, BranchInAddress, go, Link, onGitHub } from "./link";
import { FeatureList } from "./list";
import { Passed } from "./progress";
import { AsWritten } from "./reading";
import { RepositoryMenu } from "./repositories";
import { agoFrom, counted, cx, duplicateIdsIn, keyOf, scenariosIn } from "./shown";

const NARROW = "(max-width: 900px)";
const CONNECT_A_REPOSITORY = "https://github.com/novibe-org/cockpit#-connect-a-repository";

function addressNow(): Address {
  const asked = new URLSearchParams(window.location.search);
  return { branch: asked.get("branch") ?? undefined, feature: asked.get("feature") ?? undefined };
}

function useAddress(): Address {
  const [address, setAddress] = useState(addressNow);
  useEffect(() => {
    const moved = () => setAddress(addressNow());
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, []);
  return address;
}

type Unread = "failed" | "signed out" | ToInstall;

const CHOSEN = "cockpit.repository";

function remembered(): string | undefined {
  try {
    return localStorage.getItem(CHOSEN) ?? undefined;
  } catch {
    return undefined;
  }
}

function remember(repository: string) {
  try {
    localStorage.setItem(CHOSEN, repository);
  } catch {}
}

function usePlanned(branch: string | undefined, repository: string | undefined) {
  const [answer, setAnswer] = useState<Planned | Unread>();
  const [refused, setRefused] = useState<string>();
  useEffect(() => {
    let shown = true;
    setAnswer(undefined);
    setRefused(undefined);
    fetch(
      `/api/features?${new URLSearchParams({ ...(branch && { branch }), ...(repository && { repository }) })}`,
    )
      .then(async (response) => {
        if (response.status === 401) {
          if (shown) setAnswer("signed out");
          return;
        }
        const answered: unknown = await response.json();
        const toInstall = ToInstallSchema.safeParse(answered);
        if (toInstall.success) {
          if (shown) setAnswer(toInstall.data);
          return;
        }
        if (!response.ok) throw new Error(`features answered ${response.status}`);
        if (!shown) return;
        shownRepository.current = (answered as Planned).repository;
        remember(shownRepository.current);
        setAnswer(answered as Planned);
      })
      .catch(() => {
        if (shown) setAnswer("failed");
      });
    return () => {
      shown = false;
    };
  }, [branch, repository]);

  const lastChange = useRef<Promise<boolean>>(Promise.resolve(true));
  const shownRepository = useRef<string>(undefined);

  const send = async (change: Change): Promise<boolean> => {
    try {
      const shown = shownRepository.current;
      const asked = shown ? `?${new URLSearchParams({ repository: shown })}` : "";
      const response = await fetch(`/api/plan${asked}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(change),
      });
      const answered = (await response.json()) as Plan | Refused;
      if ("refused" in answered) {
        setRefused(answered.refused);
        return false;
      }
      setRefused(undefined);
      setAnswer((current) =>
        current && typeof current === "object" && "features" in current
          ? { ...current, epics: answered.epics }
          : current,
      );
      return true;
    } catch {
      setRefused("the cockpit could not change the plan");
      return false;
    }
  };

  const change = (change: Change): Promise<boolean> => {
    lastChange.current = lastChange.current.then(() => send(change));
    return lastChange.current;
  };

  return { answer, refused, change };
}

function totalsOf(features: Feature[]): string {
  const readable = features.filter((feature): feature is Readable => !feature.broken);
  const broken = features.length - readable.length;
  const scenarios = readable.reduce((count, feature) => count + scenariosIn(feature.parts), 0);
  return [
    counted(readable.length, "feature"),
    counted(scenarios, "scenario"),
    ...(broken ? [`${broken} broken`] : []),
  ].join(" · ");
}

const namedOf = ({ branch, branches }: Planned) =>
  branch === branches.default ? "The default branch" : "This branch";

function testsOf(read: Planned): string {
  if (!read.run) return `${namedOf(read)} has no test run yet`;
  const earlier = read.run.earlier ? ", for an earlier commit" : "";
  return `Tests ran ${agoFrom(read.run.finished)}${earlier}`;
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className={classes.panel}>
      <p className={classes.empty}>{children}</p>
    </div>
  );
}

function Welcome({
  title,
  text,
  action,
  children,
}: {
  title: string;
  text: string;
  action: { href: string; label: string };
  children?: ReactNode;
}) {
  return (
    <section className={cx(classes.panel, classes.welcome)}>
      <Title order={2} className={classes.panelTitle}>
        {title}
      </Title>
      <p className={classes.welcomeText}>{text}</p>
      <Button component="a" href={action.href} size="md">
        {action.label}
      </Button>
      {children && <div className={classes.welcomeMore}>{children}</div>}
    </section>
  );
}

export function App() {
  const { branch, feature: reading } = useAddress();
  const [repository, setRepository] = useState(remembered);
  const { answer, refused, change } = usePlanned(branch, repository);
  const choose = (chosen: string) => {
    setRepository(chosen);
    go(undefined, addressOf({}));
  };
  const pane = useRef<HTMLElement>(null);
  const read = answer && typeof answer === "object" && "features" in answer ? answer : undefined;
  const listed = read?.features ?? [];
  const epics = read?.epics ?? [];
  const { over, dragging } = useDragging(epics, change);
  const inAnEpic = new Set(epics.flatMap((epic) => epic.features));
  const rest = listed.filter(
    (feature) => feature.broken || !feature.id || !inAnEpic.has(feature.id),
  );
  const duplicates = duplicateIdsIn(listed);
  const reader = listed.find(
    (feature): feature is Readable => !feature.broken && keyOf(feature, duplicates) === reading,
  );

  const readerKey = reader && keyOf(reader, duplicates);
  useEffect(() => {
    if (!readerKey) return;
    pane.current?.scrollTo({ top: 0 });
    if (window.matchMedia(NARROW).matches) pane.current?.scrollIntoView({ block: "start" });
  }, [readerKey]);

  return (
    <BranchInAddress value={branch}>
      <header className={classes.bar}>
        <Title order={1} className={classes.brand}>
          <Link to={{}}>
            <picture>
              <source srcSet="/cockpit-dark.svg" media="(prefers-color-scheme: dark)" />
              <img src="/cockpit.svg" alt="" width="32" height="32" />
            </picture>
            <span className={classes.wordmark}>cockpit</span>
          </Link>
        </Title>
        {read && (
          <RepositoryMenu
            repositories={read.repositories}
            shown={read.repository}
            choose={choose}
          />
        )}
        {read && <BranchMenu branches={read.branches} shown={read.branch} />}
        {listed.length > 0 && <span className={classes.totals}>{totalsOf(listed)}</span>}
        <Passed
          parts={listed.flatMap((feature) => (feature.broken ? [] : feature.parts))}
          width={200}
        />
        {read && <span className={classes.totals}>{testsOf(read)}</span>}
        {read && !read.run && (
          <Anchor href={CONNECT_A_REPOSITORY} size="xs">
            Set up test results
          </Anchor>
        )}
        {answer && answer !== "signed out" && (
          <form method="post" action="/auth/sign-out" className={classes.signOut}>
            <Button type="submit" variant="subtle" size="compact-sm">
              Sign out
            </Button>
          </form>
        )}
      </header>
      <main className={classes.layout} {...dragging}>
        {answer === "signed out" && (
          <div className={classes.column}>
            <Welcome
              title="Sign in to the cockpit"
              text="See the features, test results and plan of the repositories you gave the NoVibe app."
              action={{ href: "/auth/sign-in", label: "Sign in with GitHub" }}
            >
              <Anchor href="/privacy" size="sm" c="dimmed">
                What the cockpit keeps about you
              </Anchor>
            </Welcome>
          </div>
        )}
        {answer && typeof answer === "object" && "install" in answer && (
          <div className={classes.column}>
            <Welcome
              title="One more step"
              text="Install the NoVibe app and choose the repositories it may read."
              action={{ href: answer.install, label: "Install the NoVibe app" }}
            />
          </div>
        )}
        {answer === undefined && (
          <div className={classes.column}>
            <div className={cx(classes.panel, classes.reading)}>
              <Loader size="sm" />
              <span>Reading {branch ?? "the default branch"}…</span>
            </div>
          </div>
        )}
        {answer === "failed" && (
          <div className={classes.column}>
            <Notice>The cockpit could not read {branch ?? "the default branch"}.</Notice>
          </div>
        )}
        {read && (
          <>
            <div className={classes.column}>
              <Epics
                epics={epics}
                features={listed}
                gone={new Set(read.gone)}
                duplicates={duplicates}
                picked={readerKey}
                refused={refused}
                over={over}
                change={change}
              />
              <fieldset aria-label="not in any epic" className={classes.group} data-unassigned>
                {epics.length > 0 && <p className={classes.groupTitle}>Not in any epic</p>}
                {listed.length === 0 ? (
                  <Notice>{namedOf(read)} has no features yet.</Notice>
                ) : (
                  <FeatureList
                    features={rest}
                    duplicates={duplicates}
                    picked={readerKey}
                    drop={
                      over?.moving === "feature" && over.epic === undefined
                        ? classes.dropInto
                        : undefined
                    }
                  />
                )}
              </fieldset>
            </div>
            {listed.length > 0 && (
              <aside ref={pane} className={classes.detail}>
                {reader ? (
                  <AsWritten
                    feature={reader}
                    source={onGitHub(read.repository, read.branch, reader.path)}
                  >
                    <EpicOf feature={reader} epics={epics} change={change} />
                  </AsWritten>
                ) : (
                  <p className={classes.empty}>Pick a feature to read it.</p>
                )}
              </aside>
            )}
          </>
        )}
      </main>
      <footer className={classes.footer}>
        <span>NoVibe cockpit</span>
        <nav aria-label="about the cockpit">
          <a href="/legal">Legal notice</a>
          <a href="/privacy">Privacy</a>
          <a href="https://github.com/novibe-org/cockpit">Source on GitHub</a>
        </nav>
      </footer>
    </BranchInAddress>
  );
}
