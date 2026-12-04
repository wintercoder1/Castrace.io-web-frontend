"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type PodcastRef = { slug: string; title: string };
type Podcast = PodcastRef & { episodes: number; transcribed_episodes: number };
type EpisodeRef = { id: string; number: number; title: string; published_at?: string };
type Episode = EpisodeRef & {
  duration_seconds?: number;
  word_count?: number; segment_count?: number; transcript_sources: string[]; speakers?: string[];
};
type Segment = { start: number; end: number; speaker: string | null; speaker_label: string | null; text: string };
type Transcript = { source: string; word_count: number; duration_seconds: number; speakers: { name: string | null; seconds: number }[]; segments: Segment[] };
type TranscriptPayload = { podcast: PodcastRef & { full_transcripts?: boolean }; episode: Episode; transcript: Transcript };
type MainTab = "about" | "lookup" | "search";
type SearchResult = {
  podcast: PodcastRef;
  episode: EpisodeRef;
  start: number;
  end: number;
  text: string;
};
type SearchState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; results: SearchResult[] };

const maxSearchPodcasts = 25;
const maxSearchCharacters = 500;

async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/casttrace/${path}`, { cache: "no-store", signal });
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
  const [podcast, setPodcast] = useState<PodcastRef | null>(null);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [selected, setSelected] = useState<EpisodeRef | null>(null);
  const [payload, setPayload] = useState<TranscriptPayload | null>(null);
  const [podcastQuery, setPodcastQuery] = useState("");
  const [episodeQuery, setEpisodeQuery] = useState("");
  const [transcriptQuery, setTranscriptQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchState, setSearchState] = useState<SearchState | null>(null);
  const [searchFiltersOpen, setSearchFiltersOpen] = useState(false);
  const [podcastPickerOpen, setPodcastPickerOpen] = useState(false);
  const [podcastFilterQuery, setPodcastFilterQuery] = useState("");
  const [selectedPodcastSlugs, setSelectedPodcastSlugs] = useState<string[]>([]);
  const [searchFrom, setSearchFrom] = useState("");
  const [searchTo, setSearchTo] = useState("");
  const [source, setSource] = useState("");
  const [transcriptStart, setTranscriptStart] = useState<number | null>(null);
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
  const podcastPickerRef = useRef<HTMLDivElement>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const episodesRequest = useRef<AbortController | null>(null);
  const transcriptRequest = useRef<AbortController | null>(null);
  const matchedSegment = useRef<HTMLElement>(null);

  useEffect(() => {
    api<{ podcasts: Podcast[] }>("podcasts")
      .then((data) => setPodcasts(data.podcasts))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoadingPodcasts(false));
  }, []);

  useEffect(() => {
    if (!podcastPickerOpen) return;

    function closeOnOutsideClick(event: PointerEvent) {
      if (event.target instanceof Node && !podcastPickerRef.current?.contains(event.target)) {
        setPodcastPickerOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPodcastPickerOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [podcastPickerOpen]);

  const filteredPodcasts = useMemo(() => podcasts.filter((item) => item.title.toLowerCase().includes(podcastQuery.toLowerCase())), [podcasts, podcastQuery]);
  const filteredFilterPodcasts = useMemo(() => podcasts.filter((item) => item.title.toLowerCase().includes(podcastFilterQuery.toLowerCase())), [podcasts, podcastFilterQuery]);
  const filteredEpisodes = useMemo(() => episodes.filter((item) => `${item.title} ${item.number}`.toLowerCase().includes(episodeQuery.toLowerCase())), [episodes, episodeQuery]);
  const matchingSegments = useMemo(() => {
    if (!payload) return [];
    const query = transcriptQuery.trim().toLowerCase();
    return payload.transcript.segments.map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => !query || `${segment.speaker ?? ""} ${segment.text}`.toLowerCase().includes(query));
  }, [payload, transcriptQuery]);
  const fullTranscript = payload?.podcast.full_transcripts !== false;
  const sourceOptions = fullTranscript ? (payload?.episode.transcript_sources ?? []) : [];
  const matchedSegmentIndex = useMemo(() => {
    if (!payload || transcriptStart === null) return -1;
    const segments = payload.transcript.segments;
    if (!segments.some(({ start, end }) => start > 0 || end > 0)) return -1;
    const containing = segments.findIndex(({ start, end }) => start <= transcriptStart && transcriptStart < end);
    return containing >= 0 ? containing : segments.findIndex(({ start }) => start >= transcriptStart);
  }, [payload, transcriptStart]);

  useEffect(() => {
    if (activeTab === "lookup" && mobileStep === "transcript" && matchedSegmentIndex >= 0) {
      matchedSegment.current?.scrollIntoView({ block: "nearest" });
    }
  }, [activeTab, mobileStep, payload, matchedSegmentIndex]);

  async function choosePodcast(item: PodcastRef) {
    episodesRequest.current?.abort();
    transcriptRequest.current?.abort();
    const request = new AbortController();
    episodesRequest.current = request;
    const { signal } = request;
    setMobileStep("episodes");
    setPodcast(item); setSelected(null); setPayload(null); setEpisodeQuery(""); setTranscriptQuery(""); setSource("");
    setEpisodes([]); setNextOffset(null); setEpisodeError(""); setTranscriptError(""); setTranscriptStart(null);
    setLoadingEpisodes(true); setLoadingTranscript(false); setLoadingMore(false);
    try {
      const result = await api<{ episodes: Episode[]; next_offset: number | null }>(`podcasts/${encodeURIComponent(item.slug)}/episodes?limit=50&order=newest`, signal);
      if (!signal.aborted) { setEpisodes(result.episodes); setNextOffset(result.next_offset); }
    } catch (err) { if (!signal.aborted) setEpisodeError((err as Error).message); }
    finally { if (!signal.aborted) setLoadingEpisodes(false); }
  }

  async function loadMore() {
    if (!podcast || nextOffset === null || loadingMore) return;
    const signal = episodesRequest.current?.signal;
    setLoadingMore(true);
    try {
      const result = await api<{ episodes: Episode[]; next_offset: number | null }>(`podcasts/${encodeURIComponent(podcast.slug)}/episodes?limit=50&order=newest&offset=${nextOffset}`, signal);
      if (!signal?.aborted) { setEpisodes((old) => [...old, ...result.episodes]); setNextOffset(result.next_offset); }
    } catch (err) { if (!signal?.aborted) setEpisodeError((err as Error).message); }
    finally { if (!signal?.aborted) setLoadingMore(false); }
  }

  async function openEpisode(show: PodcastRef, item: EpisodeRef, requestedSource = "", start: number | null = null) {
    transcriptRequest.current?.abort();
    const request = new AbortController();
    transcriptRequest.current = request;
    const { signal } = request;
    setMobileStep("transcript");
    setSelected(item); setPayload(null); setSource(requestedSource); setTranscriptQuery(""); setTranscriptError(""); setLoadingTranscript(true);
    setTranscriptStart(start);
    try {
      const query = requestedSource ? `?source=${encodeURIComponent(requestedSource)}` : "";
      const result = await api<TranscriptPayload>(`podcasts/${encodeURIComponent(show.slug)}/episodes/${encodeURIComponent(item.id)}/transcript${query}`, signal);
      if (signal.aborted) return;
      setPayload(result);
    } catch (err) { if (!signal.aborted) setTranscriptError((err as Error).message); }
    finally { if (!signal.aborted) setLoadingTranscript(false); }
  }

  async function copyTranscript() {
    if (!payload) return;
    const text = payload.transcript.segments.map((segment) => `${segment.speaker ? `${segment.speaker} ` : ""}[${clock(segment.start)}]: ${segment.text}`).join("\n\n");
    await navigator.clipboard.writeText(text);
    setCopied(true); window.setTimeout(() => setCopied(false), 1600);
  }

  function submitPodcastSearch(event: FormEvent) { event.preventDefault(); searchInput.current?.focus(); }
  function resetSearchResults() {
    searchRequest.current?.abort();
    setSearchState(null);
  }

  function changeSearchQuery(value: string) {
    setSearchQuery(value);
    resetSearchResults();
  }

  async function runSearch() {
    const query = searchQuery.trim();
    if (!query) return;
    searchRequest.current?.abort();
    setPodcastPickerOpen(false);
    if ([...query].length > maxSearchCharacters) {
      setSearchState({ status: "error", message: "Use 500 characters or fewer." });
      return;
    }
    if (searchFrom && searchTo && searchFrom > searchTo) {
      setSearchState({ status: "error", message: "The start date must be on or before the end date." });
      return;
    }

    const params = new URLSearchParams({ q: query });
    selectedPodcastSlugs.forEach((slug) => params.append("podcast", slug));
    if (searchFrom) params.set("from", searchFrom);
    if (searchTo) params.set("to", searchTo);

    const request = new AbortController();
    searchRequest.current = request;
    const { signal } = request;
    setSearchState({ status: "loading" });
    try {
      const data = await api<{ results: SearchResult[] }>(`search?${params}`, signal);
      if (!Array.isArray(data?.results)) throw new Error("CastTrace returned an invalid search response.");
      if (!signal.aborted) setSearchState({ status: "ready", results: data.results });
    } catch (err) {
      if (!signal.aborted) setSearchState({ status: "error", message: (err as Error).message });
    }
  }

  function submitTranscriptSearch(event: FormEvent) {
    event.preventDefault();
    void runSearch();
  }

  function openSearchResult(result: SearchResult) {
    const start = result.start > 0 || result.end > 0 ? result.start : null;
    setActiveTab("lookup");
    void choosePodcast(result.podcast);
    void openEpisode(result.podcast, result.episode, "", start);
  }

  function togglePodcastFilter(slug: string) {
    setSelectedPodcastSlugs((current) => {
      if (current.includes(slug)) return current.filter((item) => item !== slug);
      return current.length < maxSearchPodcasts ? [...current, slug] : current;
    });
    resetSearchResults();
  }
  function clearSearchFilters() {
    setSelectedPodcastSlugs([]); setSearchFrom(""); setSearchTo(""); setPodcastFilterQuery("");
    resetSearchResults();
  }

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
              {loadingEpisodes ? [1, 2, 3, 4].map((n) => <div className="skeleton episode-skeleton" key={n} />) : filteredEpisodes.length ? filteredEpisodes.map((item) => <button key={item.id} className={`episode-row ${selected?.id === item.id ? "is-selected" : ""}`} onClick={() => openEpisode(podcast, item)}><span className="episode-number">{String(item.number).padStart(2, "0")}</span><span className="episode-info"><strong>{item.title}</strong><small>{item.published_at ? new Date(item.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "Release date unavailable"}<i />{item.word_count ? `${item.word_count.toLocaleString()} words` : "Transcript"}</small></span><span className="episode-arrow">↗</span></button>) : <div className="empty-state">{episodeQuery ? "No episodes match that search." : "No transcribed episodes found."}</div>}
              {!loadingEpisodes && nextOffset !== null && !episodeQuery && <button className="load-more" onClick={loadMore} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load more episodes"}<span>↓</span></button>}
            </div></> : <div className="empty-prompt"><div className="prompt-icon"><Logo /></div><strong>Your next great conversation is here.</strong><p>Select a show to browse its episodes.</p><span className="prompt-step">← START WITH A PODCAST</span></div>}
        </section>

        <section className={`transcript-panel ${payload ? "has-transcript" : ""}`} aria-label="Episode transcript">
          <button className="mobile-back transcript-back" onClick={() => setMobileStep("episodes")} aria-label="Back to episodes"><span aria-hidden="true">‹</span> Episodes</button>
          {payload ? <>
            <div className="transcript-topline"><span className="transcript-label"><span className="transcript-indicator" /> {fullTranscript ? "EPISODE TRANSCRIPT" : "TRANSCRIPT EXCERPT"}</span><button className="copy-button" onClick={copyTranscript}><span>{copied ? "✓" : "▢"}</span>{copied ? "Copied" : fullTranscript ? "Copy text" : "Copy excerpt"}</button></div>
            <h2 className="transcript-title">{payload.episode.title}</h2>
            <div className="transcript-byline"><span>{payload.podcast.title}</span><i />{payload.episode.published_at ? new Date(payload.episode.published_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : `Episode ${payload.episode.number}`}</div>
            <div className="transcript-meta"><span><b>{payload.transcript.word_count.toLocaleString()}</b> words</span><span><b>{payload.transcript.segments.length.toLocaleString()}</b> segments</span><label className="source-select">{sourceOptions.length > 1 && <><span>Source</span><select value={source || payload.transcript.source} onChange={(e) => openEpisode(payload.podcast, payload.episode, e.target.value)} aria-label="Transcript source">{sourceOptions.map((item) => <option key={item} value={item}>{prettySource(item)}</option>)}</select></>}</label></div>
            <label className="search-box transcript-search"><span className="search-icon">⌕</span><input value={transcriptQuery} onChange={(e) => setTranscriptQuery(e.target.value)} placeholder={fullTranscript ? "Search within this transcript" : "Search within this excerpt"} aria-label={fullTranscript ? "Search within transcript" : "Search within excerpt"} />{transcriptQuery && <span className="match-count">{matchingSegments.length} match{matchingSegments.length === 1 ? "" : "es"}</span>}</label>
            {transcriptError && <div className="inline-error">{transcriptError}</div>}
            <div className="transcript-scroll">
              {matchingSegments.length ? matchingSegments.map(({ segment, index }) => <article className={`segment ${index === matchedSegmentIndex ? "segment-match" : ""}`} ref={index === matchedSegmentIndex ? matchedSegment : undefined} key={`${index}-${segment.start}`}><span className="segment-time">{clock(segment.start)}</span><div className="segment-copy">{segment.speaker && <span className="speaker-name">{segment.speaker}</span>}<p>{segment.text}</p></div></article>) : <div className="empty-state transcript-empty">{transcriptQuery.trim() ? `No lines match “${transcriptQuery}”.` : fullTranscript ? "No transcript text is available." : "No excerpt text is available."}</div>}
            </div>
            <div className="transcript-footnote"><span>✳</span> Transcript by <b>{prettySource(payload.transcript.source)}</b></div>
          </> : loadingTranscript ? <div className="transcript-loading"><div className="loading-orbit"><Logo /></div><strong>Opening the conversation…</strong><span>Loading transcript</span></div> : transcriptError ? <div className="empty-prompt"><div className="prompt-icon warning-icon">!</div><strong>Transcript unavailable</strong><p>{transcriptError}</p>{podcast && selected && <button className="retry-button" onClick={() => openEpisode(podcast, selected, source, transcriptStart)}>Try again</button>}</div> : <div className="empty-prompt transcript-placeholder"><div className="page-icon"><span /><span /><span /><span /></div><strong>The conversation, in full.</strong><p>Choose an episode to read its transcript.</p><span className="prompt-step">SELECT AN EPISODE TO BEGIN →</span></div>}
        </section>
      </div>
    </section>}

    {activeTab === "search" && <section className="search-page" id="search" aria-label="Search transcripts">
      <div className="search-page-inner">
        <div className="search-page-heading">
          <span className="section-kicker">SEARCH THE CONVERSATION</span>
          <h2>Find a moment in a conversation</h2>
          <p>Ask a question across searchable transcripts, or narrow it by podcast and date.</p>
        </div>

        <form className="search-composer" onSubmit={submitTranscriptSearch}>
          <span className="search-icon" aria-hidden="true">⌕</span>
          <input required value={searchQuery} onChange={(event) => changeSearchQuery(event.target.value)} placeholder="Ask a question about something said in a podcast…" aria-label="Ask a question across podcast transcripts" />
          {searchQuery && <button type="button" className="clear-search" onClick={() => changeSearchQuery("")} aria-label="Clear question">×</button>}
          <button className="search-submit" type="submit" disabled={!searchQuery.trim() || searchState?.status === "loading"} aria-label="Search transcripts"><span aria-hidden="true">→</span><span className="search-submit-label">Search</span></button>
        </form>

        <div className={`search-filters ${searchFiltersOpen ? "is-open" : ""}`}>
          <div className="search-filter-bar">
            <button type="button" className="filters-toggle" aria-expanded={searchFiltersOpen} onClick={() => { setSearchFiltersOpen((open) => !open); setPodcastPickerOpen(false); }}>
              <span className="filters-chevron" aria-hidden="true">{searchFiltersOpen ? "⌃" : "⌄"}</span>
              <span>{searchFiltersOpen ? "Filters" : "Add filters"}</span>
              <span className="filter-optional">Optional</span>
            </button>
            <span className="filters-default-note">Searches all podcasts and dates by default</span>
            {searchFiltersOpen && <button type="button" className="clear-filters" onClick={clearSearchFilters}>Clear filters</button>}
          </div>

          {searchFiltersOpen && <div className="search-filter-fields">
            <div className="filter-field podcast-filter-field">
              <label htmlFor="podcast-filter-trigger">Podcast</label>
              <div className="podcast-picker-wrap" ref={podcastPickerRef}>
                <button id="podcast-filter-trigger" type="button" className="podcast-filter-trigger" aria-expanded={podcastPickerOpen} onClick={() => setPodcastPickerOpen((open) => !open)}>
                  <span>{selectedPodcastSlugs.length ? `${selectedPodcastSlugs.length} podcast${selectedPodcastSlugs.length === 1 ? "" : "s"} selected` : "All podcasts"}</span><span className="picker-chevron" aria-hidden="true">⌄</span>
                </button>
                {podcastPickerOpen && <div className="podcast-picker" role="group" aria-label="Choose podcasts">
                  <label className="search-box picker-search"><span className="search-icon" aria-hidden="true">⌕</span><input value={podcastFilterQuery} onChange={(event) => setPodcastFilterQuery(event.target.value)} placeholder="Find a podcast" aria-label="Find a podcast to filter by" />{podcastFilterQuery && <button type="button" className="clear-search" onClick={() => setPodcastFilterQuery("")} aria-label="Clear podcast search">×</button>}</label>
                  <p className="picker-help">Choose one or more shows</p>
                  <div className="podcast-filter-list">
                    {loadingPodcasts ? <div className="empty-state">Loading podcasts…</div> : filteredFilterPodcasts.length ? filteredFilterPodcasts.map((item) => <label className="podcast-filter-option" key={item.slug}>
                      <input type="checkbox" checked={selectedPodcastSlugs.includes(item.slug)} disabled={selectedPodcastSlugs.length >= maxSearchPodcasts && !selectedPodcastSlugs.includes(item.slug)} onChange={() => togglePodcastFilter(item.slug)} />
                      <span className="podcast-filter-name">{item.title}</span>
                      <small>{item.transcribed_episodes.toLocaleString()} transcripts</small>
                    </label>) : <div className="empty-state">No podcasts match that search.</div>}
                  </div>
                  <div className="picker-count">{selectedPodcastSlugs.length === maxSearchPodcasts ? "25 podcasts selected. Deselect one to add another." : `Showing ${filteredFilterPodcasts.length} of ${podcasts.length} podcasts`}</div>
                </div>}
              </div>
            </div>
            <div className="filter-field date-filter-field">
              <label>Date range</label>
              <div className="date-inputs">
                <label className="date-input"><span>From</span><input type="date" aria-label="Search episodes from this date" value={searchFrom} onChange={(event) => { setSearchFrom(event.target.value); resetSearchResults(); }} /></label>
                <label className="date-input"><span>To</span><input type="date" aria-label="Search episodes through this date" value={searchTo} onChange={(event) => { setSearchTo(event.target.value); resetSearchResults(); }} /></label>
              </div>
            </div>
            <p className="filter-range-help">Leave blank to search all podcasts and dates. A single date sets only that side of the range.</p>
          </div>}
        </div>

        {searchState && <section className="search-results" aria-label="Search results" aria-busy={searchState.status === "loading"}>
          {searchState.status === "loading" && <p className="empty-state" role="status">Searching transcripts…</p>}
          {searchState.status === "error" && <div className="notice error-notice" role="alert"><span aria-hidden="true">!</span><div><strong>We couldn’t complete the search.</strong><p>{searchState.message}</p></div></div>}
          {searchState.status === "ready" && <>
            <div className="search-results-heading">
              <h3>Matching passages</h3>
              <span className="search-result-count" role="status">{searchState.results.length} {searchState.results.length === 1 ? "match" : "matches"}</span>
            </div>
            {searchState.results.length ? <div className="search-results-list">
              {searchState.results.map((result, index) => {
                const date = result.episode.published_at
                  ? new Date(result.episode.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
                  : null;
                const timestamp = result.start > 0 || result.end > 0 ? clock(result.start) : null;
                return <article className="search-result-row" key={`${result.podcast.slug}-${result.episode.id}-${result.start}-${index}`}>
                  <span className="search-result-podcast">{result.podcast.title || result.podcast.slug}</span>
                  <h4>{result.episode.title}</h4>
                  {(date || timestamp) && <div className="search-result-meta">
                    {date && <span>{date}</span>}{date && timestamp && <i aria-hidden="true" />}
                    {timestamp && <span>{timestamp}{result.end > result.start ? `–${clock(result.end)}` : ""}</span>}
                  </div>}
                  <p>{result.text.replace(/^(?:SPEAKER[_ -]\d+|Speaker):/gim, "Unknown speaker:")}</p>
                  <button type="button" className="search-result-link" aria-label={`Open transcript for ${result.episode.title}${timestamp ? ` at ${timestamp}` : ""}`} onClick={() => openSearchResult(result)}>
                    Open transcript <span aria-hidden="true">↗</span>
                  </button>
                </article>;
              })}
            </div> : <p className="empty-state">No matching passages. Try a different question or broaden the filters.</p>}
          </>}
        </section>}
      </div>
    </section>}

    <footer className="site-footer"><button className="footer-brand footer-brand-button" type="button" onClick={() => setActiveTab("about")}><Logo />casttrace</button><span>Good conversations deserve to be found.</span><span className="footer-copy">© 2026 CastTrace</span></footer>
  </main>;
}
