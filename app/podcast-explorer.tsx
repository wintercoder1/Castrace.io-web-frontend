"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type Podcast = { slug: string; title: string; episodes: number; transcribed_episodes: number };
type Episode = {
  id: string; number: number; title: string; published_at?: string; duration_seconds?: number;
  word_count?: number; segment_count?: number; transcript_sources: string[]; speakers?: string[];
};
type Segment = { start: number; end: number; speaker: string | null; speaker_label: string | null; text: string };
type Transcript = { source: string; word_count: number; duration_seconds: number; speakers: { name: string | null; seconds: number }[]; segments: Segment[] };
type TranscriptPayload = { podcast: { slug: string; title: string }; episode: Episode; transcript: Transcript };
type MainTab = "about" | "lookup" | "search";

async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/api/casttrace/${path}`, { cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message ?? `Request failed (${response.status})`);
  return data as T;
}

function clock(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const rest = value % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}` : `${minutes}:${String(rest).padStart(2, "0")}`;
}

function prettySource(source: string) {
  return source.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function Logo() {
  return <svg className="logo-mark" viewBox="0 0 52 52" aria-hidden="true">
    <rect x="2" y="21" width="7" height="10" rx="3.5" fill="#2e68d4" />
    <rect x="13" y="13" width="7" height="26" rx="3.5" fill="#17356d" />
    <rect x="24" y="5" width="7" height="42" rx="3.5" fill="#102858" />
    <rect x="35" y="15" width="7" height="22" rx="3.5" fill="#17356d" />
    <rect x="46" y="20" width="4" height="12" rx="2" fill="#102858" />
  </svg>;
}

export default function PodcastExplorer() {
  const [activeTab, setActiveTab] = useState<MainTab>("about");
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [mobileStep, setMobileStep] = useState<"podcasts" | "episodes" | "transcript">("podcasts");
  const [podcast, setPodcast] = useState<Podcast | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [selected, setSelected] = useState<Episode | null>(null);
  const [payload, setPayload] = useState<TranscriptPayload | null>(null);
  const [podcastQuery, setPodcastQuery] = useState("");
  const [episodeQuery, setEpisodeQuery] = useState("");
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [source, setSource] = useState("");
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingPodcasts, setLoadingPodcasts] = useState(true);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [loadingTranscript, setLoadingTranscript] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [episodeError, setEpisodeError] = useState("");
  const [transcriptError, setTranscriptError] = useState("");
  const [copied, setCopied] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ podcasts: Podcast[] }>("podcasts")
      .then((data) => setPodcasts(data.podcasts))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoadingPodcasts(false));
  }, []);

  const filteredPodcasts = useMemo(() => podcasts.filter((item) => item.title.toLowerCase().includes(podcastQuery.toLowerCase())), [podcasts, podcastQuery]);
  const filteredEpisodes = useMemo(() => episodes.filter((item) => `${item.title} ${item.number}`.toLowerCase().includes(episodeQuery.toLowerCase())), [episodes, episodeQuery]);
  const matchingSegments = useMemo(() => {
    if (!payload) return [];
    const query = transcriptQuery.trim().toLowerCase();
    return payload.transcript.segments.map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => !query || `${segment.speaker ?? ""} ${segment.text}`.toLowerCase().includes(query));
  }, [payload, transcriptQuery]);
  const sourceOptions = selected?.transcript_sources ?? [];

  async function choosePodcast(item: Podcast) {
    setMobileStep("episodes");
    setPodcast(item); setSelected(null); setPayload(null); setEpisodeQuery(""); setTranscriptQuery(""); setSource("");
    setEpisodes([]); setNextOffset(null); setEpisodeError(""); setTranscriptError(""); setLoadingEpisodes(true);
    try {
      const result = await api<{ episodes: Episode[]; next_offset: number | null }>(`podcasts/${encodeURIComponent(item.slug)}/episodes?limit=50&order=newest`);
      setEpisodes(result.episodes); setNextOffset(result.next_offset);
    } catch (err) { setEpisodeError((err as Error).message); }
    finally { setLoadingEpisodes(false); }
  }

  async function loadMore() {
    if (!podcast || nextOffset === null || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await api<{ episodes: Episode[]; next_offset: number | null }>(`podcasts/${encodeURIComponent(podcast.slug)}/episodes?limit=50&order=newest&offset=${nextOffset}`);
      setEpisodes((old) => [...old, ...result.episodes]); setNextOffset(result.next_offset);
    } catch (err) { setEpisodeError((err as Error).message); }
    finally { setLoadingMore(false); }
  }

  async function openEpisode(item: Episode, requestedSource = "") {
    if (!podcast) return;
    setMobileStep("transcript");
    setSelected(item); setPayload(null); setSource(requestedSource); setTranscriptQuery(""); setTranscriptError(""); setLoadingTranscript(true);
    try {
      const query = requestedSource ? `?source=${encodeURIComponent(requestedSource)}` : "";
      const result = await api<TranscriptPayload>(`podcasts/${encodeURIComponent(podcast.slug)}/episodes/${encodeURIComponent(item.id)}/transcript${query}`);
      setPayload(result);
    } catch (err) { setTranscriptError((err as Error).message); }
    finally { setLoadingTranscript(false); }
  }

  async function copyTranscript() {
    if (!payload) return;
    const text = payload.transcript.segments.map((segment) => `${segment.speaker ? `${segment.speaker} ` : ""}[${clock(segment.start)}]: ${segment.text}`).join("\n\n");
    await navigator.clipboard.writeText(text);
    setCopied(true); window.setTimeout(() => setCopied(false), 1600);
  }

  function submitPodcastSearch(event: FormEvent) { event.preventDefault(); searchInput.current?.focus(); }

  return <main className={`app-shell page-${activeTab}`}>
    <header className="topbar">
      <button className="brand brand-button" type="button" onClick={() => setActiveTab("about")} aria-label="CastTrace About"><Logo /><span>casttrace</span></button>
      <nav className="main-nav" aria-label="Main navigation">
        <button type="button" className={`nav-link ${activeTab === "about" ? "is-active" : ""}`} aria-current={activeTab === "about" ? "page" : undefined} onClick={() => setActiveTab("about")}>About</button>
        <button type="button" className={`nav-link ${activeTab === "lookup" ? "is-active" : ""}`} aria-current={activeTab === "lookup" ? "page" : undefined} onClick={() => setActiveTab("lookup")}>Transcript Lookup</button>
        <button type="button" className={`nav-link ${activeTab === "search" ? "is-active" : ""}`} aria-current={activeTab === "search" ? "page" : undefined} onClick={() => setActiveTab("search")}>Search</button>
      </nav>
    </header>

    {activeTab === "about" && <section className="hero" id="about" aria-label="About CastTrace">
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-line" /> THE WORDS BEHIND THE AUDIO</div>
        <h1>Find the moment.<br /><span>Read the conversation.</span></h1>
        <p>Explore podcast episodes and follow every idea, one transcript at a time.</p>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="art-ring ring-one" /><div className="art-ring ring-two" /><div className="art-core"><Logo /></div><span className="art-dot dot-a" /><span className="art-dot dot-b" /><span className="art-dot dot-c" /></div>
    </section>}

    {activeTab === "lookup" && <section className="explorer" aria-label="Transcript Lookup" id="lookup">
      <div className="section-heading"><div><span className="section-kicker">YOUR LISTENING, IN TEXT</span><h2>Explore the library</h2></div><div className="library-count"><strong>{podcasts.length || "—"}</strong><span>podcasts</span></div></div>
      {error && <div className="notice error-notice"><span>!</span><div><strong>We couldn’t load the podcast library.</strong><p>{error}</p></div><button onClick={() => window.location.reload()}>Try again</button></div>}
      <div className={`workspace mobile-step-${mobileStep}`}>
        <aside className="show-panel">
          <div className="panel-heading"><div><span className="panel-step">01</span><h3>Choose a podcast</h3></div><span className="small-count">{podcasts.length}</span></div>
          <form className="search-box" onSubmit={submitPodcastSearch}><span className="search-icon">⌕</span><input ref={searchInput} value={podcastQuery} onChange={(e) => setPodcastQuery(e.target.value)} placeholder="Find a podcast" aria-label="Find a podcast" />{podcastQuery && <button type="button" className="clear-search" onClick={() => setPodcastQuery("")} aria-label="Clear search">×</button>}</form>
          <div className="show-list" role="listbox" aria-label="Podcasts">
            {loadingPodcasts ? <div className="skeleton-list">{[1, 2, 3, 4].map((n) => <div className="skeleton show-skeleton" key={n} />)}</div> : filteredPodcasts.length ? filteredPodcasts.map((item, index) => <button key={item.slug} role="option" aria-selected={podcast?.slug === item.slug} className={`show-row ${podcast?.slug === item.slug ? "is-selected" : ""}`} onClick={() => choosePodcast(item)}><span className={`show-avatar avatar-${index % 5}`}>{item.title.slice(0, 1).toUpperCase()}</span><span className="show-info"><strong>{item.title}</strong><small>{item.transcribed_episodes.toLocaleString()} transcripts</small></span><span className="row-arrow">›</span></button>) : <div className="empty-state">No podcasts match that search.</div>}
          </div>
          <div className="panel-footer"><span className="footer-wave"><Logo /></span><span>New shows added as they’re transcribed</span></div>
        </aside>

        <section className="episode-panel" aria-label="Episodes">
          <div className="panel-heading"><button className="mobile-back episode-back" onClick={() => setMobileStep("podcasts")} aria-label="Back to podcasts"><span aria-hidden="true">‹</span> Podcasts</button><div><span className="panel-step">02</span><h3>{podcast ? podcast.title : "Choose an episode"}</h3></div>{podcast && <span className="small-count">{episodes.length}{nextOffset !== null ? "+" : ""}</span>}</div>
          {podcast ? <><div className="episode-toolbar"><p>Browse the latest episodes with transcripts.</p><label className="search-box episode-search"><span className="search-icon">⌕</span><input value={episodeQuery} onChange={(e) => setEpisodeQuery(e.target.value)} placeholder="Search episodes" aria-label="Search episodes" />{episodeQuery && <button type="button" className="clear-search" onClick={() => setEpisodeQuery("")} aria-label="Clear search">×</button>}</label></div>
            {episodeError && <div className="inline-error">{episodeError}</div>}
            <div className="episode-list">
              {loadingEpisodes ? [1, 2, 3, 4].map((n) => <div className="skeleton episode-skeleton" key={n} />) : filteredEpisodes.length ? filteredEpisodes.map((item) => <button key={item.id} className={`episode-row ${selected?.id === item.id ? "is-selected" : ""}`} onClick={() => openEpisode(item)}><span className="episode-number">{String(item.number).padStart(2, "0")}</span><span className="episode-info"><strong>{item.title}</strong><small>{item.published_at ? new Date(item.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "Release date unavailable"}<i />{item.word_count ? `${item.word_count.toLocaleString()} words` : "Transcript"}</small></span><span className="episode-arrow">↗</span></button>) : <div className="empty-state">{episodeQuery ? "No episodes match that search." : "No transcribed episodes found."}</div>}
              {!loadingEpisodes && nextOffset !== null && !episodeQuery && <button className="load-more" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more episodes"}<span>↓</span></button>}
            </div></> : <div className="empty-prompt"><div className="prompt-icon"><Logo /></div><strong>Your next great conversation is here.</strong><p>Select a show to browse its episodes.</p><span className="prompt-step">← START WITH A PODCAST</span></div>}
        </section>

        <section className={`transcript-panel ${payload ? "has-transcript" : ""}`} aria-label="Episode transcript">
          <button className="mobile-back transcript-back" onClick={() => setMobileStep("episodes")} aria-label="Back to episodes"><span aria-hidden="true">‹</span> Episodes</button>
          {payload ? <>
            <div className="transcript-topline"><span className="transcript-label"><span className="transcript-indicator" /> EPISODE TRANSCRIPT</span><button className="copy-button" onClick={copyTranscript}><span>{copied ? "✓" : "▢"}</span>{copied ? "Copied" : "Copy text"}</button></div>
            <h2 className="transcript-title">{payload.episode.title}</h2>
            <div className="transcript-byline"><span>{payload.podcast.title}</span><i />{payload.episode.published_at ? new Date(payload.episode.published_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : `Episode ${payload.episode.number}`}</div>
            <div className="transcript-meta"><span><b>{payload.transcript.word_count.toLocaleString()}</b> words</span><span><b>{payload.transcript.segments.length.toLocaleString()}</b> segments</span><label className="source-select">{sourceOptions.length > 1 && <><span>Source</span><select value={source || payload.transcript.source} onChange={(e) => openEpisode(selected!, e.target.value)} aria-label="Transcript source">{sourceOptions.map((item) => <option key={item} value={item}>{prettySource(item)}</option>)}</select></>}</label></div>
            <label className="search-box transcript-search"><span className="search-icon">⌕</span><input value={transcriptQuery} onChange={(e) => setTranscriptQuery(e.target.value)} placeholder="Search within this transcript" aria-label="Search within transcript" />{transcriptQuery && <span className="match-count">{matchingSegments.length} match{matchingSegments.length === 1 ? "" : "es"}</span>}</label>
            {transcriptError && <div className="inline-error">{transcriptError}</div>}
            <div className="transcript-scroll">
              {matchingSegments.length ? matchingSegments.map(({ segment, index }) => <article className="segment" key={`${index}-${segment.start}`}><span className="segment-time">{clock(segment.start)}</span><div className="segment-copy">{segment.speaker && <span className="speaker-name">{segment.speaker}</span>}<p>{segment.text}</p></div></article>) : <div className="empty-state transcript-empty">No transcript lines match “{transcriptQuery}”.</div>}
            </div>
            <div className="transcript-footnote"><span>✳</span> Transcript by <b>{prettySource(payload.transcript.source)}</b></div>
          </> : loadingTranscript ? <div className="transcript-loading"><div className="loading-orbit"><Logo /></div><strong>Opening the conversation…</strong><span>Loading transcript</span></div> : transcriptError ? <div className="empty-prompt"><div className="prompt-icon warning-icon">!</div><strong>Transcript unavailable</strong><p>{transcriptError}</p>{selected && <button className="retry-button" onClick={() => openEpisode(selected)}>Try again</button>}</div> : <div className="empty-prompt transcript-placeholder"><div className="page-icon"><span /><span /><span /><span /></div><strong>The conversation, in full.</strong><p>Choose an episode to read its transcript.</p><span className="prompt-step">SELECT AN EPISODE TO BEGIN →</span></div>}
        </section>
      </div>
    </section>}

    {activeTab === "search" && <section className="coming-soon-page" id="search" aria-label="Search"><h1>Coming Soon</h1></section>}

    <footer className="site-footer"><button className="footer-brand footer-brand-button" type="button" onClick={() => setActiveTab("about")}><Logo />casttrace</button><span>Good conversations deserve to be found.</span><span className="footer-copy">© 2026 CastTrace</span></footer>
  </main>;
}
