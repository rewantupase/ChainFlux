import { Building2, MessageCircleQuestion, Search, Settings2, Warehouse } from "lucide-react";
import { useEffect, useState } from "react";

import { apiBaseUrl, getFresh, isDemo } from "../api/client";
import type { Brief, Health } from "../api/types";
import { useApi } from "../api/useApi";
import { rankBriefs } from "../ask";
import { type Appearance, appearances } from "../appearance";
import { useWorkspace } from "../context";
import { longDate } from "../format";
import { type SectionId, sections } from "../sections";
import { Badge, Group, ProductTile, Row, Segmented, Sheet, Tile } from "./ui";

export function SearchSheet({ onClose }: { onClose: () => void }) {
  const { catalog, go } = useWorkspace();
  const briefs = useApi<Brief[]>("/api/briefs");
  const [query, setQuery] = useState("");
  const text = query.trim().toLowerCase();
  const match = (name: string) => name.toLowerCase().includes(text);
  const open = (section: SectionId, focus?: string) => {
    onClose();
    go(section, focus);
  };

  const products = text
    ? catalog.products.filter((item) => match(item.name) || match(item.category))
    : [];
  const places = text ? catalog.warehouses.filter((item) => match(item.name)) : [];
  const makers = text
    ? catalog.suppliers.filter((item) => match(item.name) || match(item.city))
    : [];
  const pages = sections.filter((item) => !text || match(item.title) || match(item.tab));
  const answers = text ? rankBriefs(text, briefs.data ?? []).slice(0, 3) : [];
  const found = products.length + places.length + makers.length + pages.length + answers.length;

  return (
    <Sheet title="Search" onClose={onClose}>
      <label className="field mb-5">
        <Search size={18} aria-hidden="true" />
        <span className="sr-only">Search ChainFlux</span>
        <input
          id="global-search"
          type="search"
          autoFocus
          placeholder="Products, suppliers, questions"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="min-h-[45dvh]">
        {products.length ? (
          <Group title="Products">
            <div className="card list">
              {products.map((item) => (
                <Row
                  key={item.id}
                  icon={<ProductTile category={item.category} />}
                  title={item.name}
                  detail={item.category}
                  onClick={() => open("demand-intelligence", item.id)}
                />
              ))}
            </div>
          </Group>
        ) : null}
        {makers.length || places.length ? (
          <Group title="Suppliers and warehouses">
            <div className="card list">
              {makers.map((item) => (
                <Row
                  key={item.id}
                  icon={<Tile icon={Building2} tint="indigo" />}
                  title={item.name}
                  detail={item.city}
                  onClick={() => open("supplier-intelligence", item.id)}
                />
              ))}
              {places.map((item) => (
                <Row
                  key={item.id}
                  icon={<Tile icon={Warehouse} tint="orange" />}
                  title={item.name}
                  detail="Warehouse"
                  onClick={() => open("ai-decision-workspace", `warehouse-${item.id}`)}
                />
              ))}
            </div>
          </Group>
        ) : null}
        {answers.length ? (
          <Group title="Answers">
            <div className="card list">
              {answers.map((item) => (
                <Row
                  key={item.id}
                  icon={<Tile icon={MessageCircleQuestion} tint="purple" />}
                  title={item.question}
                  onClick={() => open("ai-decision-workspace", item.id)}
                />
              ))}
            </div>
          </Group>
        ) : null}
        {pages.length ? (
          <Group title="Sections">
            <div className="card list">
              {pages.map((item) => (
                <Row
                  key={item.id}
                  icon={<Tile icon={item.icon} tint={item.tint} />}
                  title={item.title}
                  onClick={() => open(item.id)}
                />
              ))}
            </div>
          </Group>
        ) : null}
        {found === 0 ? <p className="dim px-1">Nothing matches "{query.trim()}".</p> : null}
      </div>
    </Sheet>
  );
}

export function MoreSheet({
  onClose,
  onSettings,
}: {
  onClose: () => void;
  onSettings: () => void;
}) {
  const { go } = useWorkspace();
  return (
    <Sheet title="More" onClose={onClose}>
      <div className="card list">
        {sections
          .filter((item) =>
            ["supplier-intelligence", "risk-simulation", "ai-decision-workspace"].includes(item.id),
          )
          .map((item) => (
            <Row
              key={item.id}
              icon={<Tile icon={item.icon} tint={item.tint} />}
              title={item.title}
              onClick={() => {
                onClose();
                go(item.id);
              }}
            />
          ))}
        <Row
          icon={<Tile icon={Settings2} tint="gray" />}
          title="Settings"
          onClick={() => {
            onClose();
            onSettings();
          }}
        />
      </div>
    </Sheet>
  );
}

export function SettingsSheet({
  appearance,
  onAppearance,
  onClose,
}: {
  appearance: Appearance;
  onAppearance: (value: Appearance) => void;
  onClose: () => void;
}) {
  const { catalog } = useWorkspace();
  return (
    <Sheet title="Settings" onClose={onClose}>
      <Group>
        <Segmented
          label="Appearance"
          options={appearances}
          value={appearance}
          onChange={onAppearance}
        />
      </Group>
      <Group title="Workspace" footer={catalog.workspace.description}>
        <div className="card list">
          <Row title="Company" end={catalog.workspace.name} />
          <Row title="Data as of" end={longDate(catalog.as_of)} />
        </div>
      </Group>
      <Group
        title="System"
        footer={
          isDemo
            ? "This demo replays results recorded from the ChainFlux API. Your order decisions are saved in this browser only."
            : undefined
        }
      >
        {isDemo ? (
          <div className="card list">
            <Row title="Mode" end="Demo" />
          </div>
        ) : (
          <HealthRows />
        )}
      </Group>
    </Sheet>
  );
}

function HealthRows() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setHealth(null);
    setError(null);
    getFresh<Health>("/health")
      .then((body) => live && setHealth(body))
      .catch((reason: unknown) => live && setError(reason instanceof Error ? reason.message : "Failed"));
    return () => {
      live = false;
    };
  }, [attempt]);

  return (
    <div className="card list">
      <Row
        title="Server"
        detail={error ?? (apiBaseUrl() || window.location.origin)}
        end={
          error ? (
            <Badge tone="red">Not responding</Badge>
          ) : health ? (
            <Badge tone="green">Running {health.version}</Badge>
          ) : (
            "Checking"
          )
        }
      />
      {health ? (
        <Row
          title="Database"
          end={
            health.dependencies.database === "ok" ? (
              <Badge tone="green">Connected</Badge>
            ) : (
              <Badge tone="red">Unavailable</Badge>
            )
          }
        />
      ) : null}
      <button type="button" className="row" onClick={() => setAttempt((value) => value + 1)}>
        <span style={{ color: "var(--tint)" }}>Check again</span>
      </button>
    </div>
  );
}
