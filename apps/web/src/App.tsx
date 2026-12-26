import { Bell, CircleCheck, Ellipsis, Search, Settings2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { listDecisions, removeDecision, saveDecision } from "./api/client";
import type { Catalog, Decision, Overview } from "./api/types";
import { useApi } from "./api/useApi";
import { applyAppearance, readAppearance } from "./appearance";
import { MoreSheet, SearchSheet, SettingsSheet } from "./components/Panels";
import { Loaded, Sheet, Tile } from "./components/ui";
import { lookup, type Workspace, WorkspaceProvider } from "./context";
import { longDate } from "./format";
import { getSection, isSectionId, type SectionId, sectionFromHash, sections } from "./sections";
import { Ask } from "./views/Ask";
import { Demand } from "./views/Demand";
import { AlertRows, Home } from "./views/Home";
import { Inventory } from "./views/Inventory";
import { Procurement } from "./views/Procurement";
import { Risk } from "./views/Risk";
import { Suppliers } from "./views/Suppliers";

type Panel = "search" | "alerts" | "more" | "settings";

const tabs: SectionId[] = [
  "command-center",
  "demand-intelligence",
  "inventory-intelligence",
  "procurement-studio",
];

const views: Record<SectionId, (props: { focus?: string }) => React.ReactNode> = {
  "command-center": Home,
  "demand-intelligence": Demand,
  "inventory-intelligence": Inventory,
  "supplier-intelligence": Suppliers,
  "procurement-studio": Procurement,
  "risk-simulation": Risk,
  "ai-decision-workspace": Ask,
};

export function App() {
  const catalog = useApi<Catalog>("/api/catalog");
  if (!catalog.data) {
    return (
      <div className="content pt-16">
        <h1 className="large-title mb-5">ChainFlux</h1>
        <Loaded state={catalog} height={420}>
          {() => null}
        </Loaded>
      </div>
    );
  }
  return <Main catalog={catalog.data} />;
}

function Main({ catalog }: { catalog: Catalog }) {
  // `visit` changes on every navigation, so a section opens fresh with its focus.
  const [place, setPlace] = useState<{ section: SectionId; focus?: string; visit: number }>(() => ({
    section: sectionFromHash(window.location.hash),
    visit: 0,
  }));
  const [panel, setPanel] = useState<Panel | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [appearance, setAppearance] = useState(readAppearance);
  const page = useRef<HTMLDivElement>(null);
  const alerts = useApi<Overview>("/api/overview").data?.alerts ?? [];
  const section = getSection(place.section);

  const go = useCallback((id: SectionId, focus?: string) => {
    setPlace((now) => ({ section: id, focus, visit: now.visit + 1 }));
    if (window.location.hash !== `#${id}`) {
      window.location.hash = id;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      const id = window.location.hash.slice(1);
      if (isSectionId(id)) {
        setPlace((now) => (now.section === id ? now : { section: id, visit: now.visit + 1 }));
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    page.current?.scrollTo(0, 0);
    setScrolled(false);
  }, [place.visit]);

  useEffect(() => {
    document.title = `${section.title} · ChainFlux`;
  }, [section.title]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!document.querySelector("dialog[open]")) {
          setPanel("search");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 2600);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  useEffect(() => {
    listDecisions()
      .then(setDecisions)
      .catch(() => setToast("Saved decisions did not load"));
  }, []);

  const workspace = useMemo<Workspace>(
    () => ({
      catalog,
      product: lookup(catalog.products),
      supplier: lookup(catalog.suppliers),
      warehouse: lookup(catalog.warehouses),
      decisions,
      go,
      notify: setToast,
      decide: async (lines, status) => {
        let done = 0;
        try {
          for (const line of lines) {
            await saveDecision(line, status);
            done += 1;
          }
          const verb = status === "approved" ? "approved" : "put on hold";
          setToast(`${done} ${done === 1 ? "order" : "orders"} ${verb}`);
        } catch (error) {
          const reason = error instanceof Error ? error.message : "Unknown error";
          setToast(done ? `Saved ${done} of ${lines.length}. ${reason}` : reason);
        }
        setDecisions(await listDecisions().catch(() => decisions));
      },
      undecide: async (id) => {
        try {
          await removeDecision(id);
          setToast("Decision cleared");
        } catch (error) {
          setToast(error instanceof Error ? error.message : "The decision was not cleared");
        }
        setDecisions(await listDecisions().catch(() => decisions));
      },
    }),
    [catalog, decisions, go],
  );

  const closePanel = useCallback(() => setPanel(null), []);
  const View = views[section.id];
  const urgent = alerts.filter((alert) => alert.level === "critical").length;

  return (
    <WorkspaceProvider value={workspace}>
      <div className="shell">
        <nav className="sidebar" aria-label="Sections">
          <div className="flex items-center gap-3 px-2.5 pb-5">
            <Logo />
            <span>
              <strong className="block leading-tight">ChainFlux</strong>
              <span className="dim small">{catalog.workspace.name}</span>
            </span>
          </div>
          {sections.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="side-link"
              aria-current={item.id === section.id ? "page" : undefined}
              onClick={(event) => {
                event.preventDefault();
                go(item.id);
              }}
            >
              <Tile icon={item.icon} tint={item.tint} />
              {item.title}
            </a>
          ))}
          <button type="button" className="side-link mt-auto" onClick={() => setPanel("settings")}>
            <Tile icon={Settings2} tint="gray" />
            Settings
          </button>
        </nav>

        <div
          ref={page}
          className="page"
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 44)}
        >
          <div className={`navbar${scrolled ? " scrolled" : ""}`}>
            <strong aria-hidden="true">{section.title}</strong>
            <div className="actions">
              <button
                type="button"
                className="icon-button"
                aria-label="Search"
                onClick={() => setPanel("search")}
              >
                <Search size={22} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Alerts, ${urgent} critical`}
                onClick={() => setPanel("alerts")}
              >
                <Bell size={22} aria-hidden="true" />
                {urgent ? <span className="count">{urgent}</span> : null}
              </button>
            </div>
          </div>
          <main className="content">
            <h1 className="large-title">{section.title}</h1>
            <p className="subtitle">
              {catalog.workspace.name} · {longDate(catalog.as_of)} · Fictional data
            </p>
            <div key={place.visit} className="view">
              <View focus={place.focus} />
            </div>
          </main>
        </div>

        <nav className="tabbar" aria-label="Tabs">
          {tabs.map((id) => {
            const item = getSection(id);
            return (
              <a
                key={id}
                href={`#${id}`}
                className="tab"
                aria-current={id === section.id ? "page" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  go(id);
                }}
              >
                <item.icon size={23} aria-hidden="true" />
                {item.tab}
              </a>
            );
          })}
          <button
            type="button"
            className="tab"
            data-active={!tabs.includes(section.id)}
            onClick={() => setPanel("more")}
          >
            <Ellipsis size={23} aria-hidden="true" />
            More
          </button>
        </nav>
      </div>

      {panel === "search" ? <SearchSheet onClose={closePanel} /> : null}
      {panel === "more" ? (
        <MoreSheet onClose={closePanel} onSettings={() => setPanel("settings")} />
      ) : null}
      {panel === "settings" ? (
        <SettingsSheet
          appearance={appearance}
          onAppearance={(value) => {
            applyAppearance(value);
            setAppearance(value);
          }}
          onClose={closePanel}
        />
      ) : null}
      {panel === "alerts" ? (
        <Sheet title="Alerts" onClose={closePanel}>
          <AlertRows alerts={alerts} onOpen={closePanel} />
        </Sheet>
      ) : null}
      <div role="status">
        {toast ? (
          <div className="toast" popover="manual" ref={(element) => element?.showPopover()}>
            <CircleCheck size={20} color="var(--tint)" aria-hidden="true" />
            {toast}
          </div>
        ) : null}
      </div>
    </WorkspaceProvider>
  );
}

function Logo() {
  return (
    <svg width="40" height="40" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="7.5" fill="#0A6CFF" />
      <path
        d="M7 20.5h4.2c2.6 0 3.2-9 6-9H25"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="7.5" cy="20.5" r="2.7" fill="#fff" />
      <circle cx="24.5" cy="11.5" r="2.7" fill="#fff" />
    </svg>
  );
}
