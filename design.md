# animePLUS — Design System

Documento di riferimento per l'interfaccia. Descrive **ciò che esiste realmente nel
codice**, con i percorsi dei file, non un'aspirazione. Dove qualcosa manca o è
incompleto, è indicato esplicitamente.

Ultimo aggiornamento: nuova identità **Koma** (dicembre 2026).

---

## 1. Principi

**Koma** (コマ) è la vignetta di un manga. L'interfaccia è una pagina stampata in nero su carta:
tagli obliqui, retino, un solo colore.

**1. Il colore lo portano le copertine.** L'interfaccia è nera, grigia e bianco carta, con un solo
accento: il viola dei capelli di Fern.

**2. Niente scatole.** Le cose si separano con lo spazio o con una riga sottile. Niente ombre,
vetro o schede con bordo. Hanno un fondo solo i campi, i menu e i dialoghi.

**3. L'obliquo è la firma.** Pulsanti principali, miniature degli episodi, segno della voce attiva e
cursori hanno la stessa inclinazione, `--slant` (-9°). Le locandine restano dritte.

**4. Il colore viene dal tema, mai scritto a mano.** Fa eccezione ciò che sta sopra un video.

**5. Il movimento è decorativo, mai necessario** (§7).

---

## 2. Colori

### 2.1 Come funziona il tema

Classe `.dark` su `<html>`: notte, giorno o sistema. La scelta è in `localStorage`, chiave
`"theme"`, perché va letta in modo sincrono prima di React, altrimenti si vede un lampo del tema
sbagliato (`renderer/helpers/theme/theme-helper.ts`). Le vecchie palette sono state tolte:
l'identità è una sola.

### 2.2 Token

HSL **senza** `hsl()`, che è in `tailwind.config.js`. I valori sono in `styles/global.css`.

| Token | Notte | Giorno | Uso |
|---|---|---|---|
| `--background` | `#16181B` | `#F0F1F1` | fondo |
| `--foreground` | `#E9EBEC` | `#16181B` | testo |
| `--muted`, `--popover` | `#202327` | `#E4E7E8` | campi, menu, dialoghi |
| `--muted-foreground` | `#A0A8AF` | `#565E66` | testo secondario |
| `--border` | `#30353A` | `#D3D7D9` | riga sottile |
| `--input` | `#4A5159` | `#A8B1B7` | contorno dei pulsanti quieti |
| `--paper` | `#C7CBCE` | `#FFFFFF` | carta sotto il retino |
| `--accent-solid` | `#7D4FA0` | `#7D4FA0` | fondo dei pulsanti, testo bianco |
| `--accent-glow` | `#B994DB` | `#7D4FA0` | linee, avanzamento, voce attiva, link |

> `--accent-solid` è un **fondo**, `--accent-glow` una **linea o un testo**. Il viola pieno come
> testo sul nero non si legge.

---

## 3. Tipografia

Due caratteri, inclusi nell'app (`assets/fonts/`, licenza OFL):

| Carattere | Classe | Uso |
|---|---|---|
| Shippori Antique | `font-display` | titoli e numeri |
| Zen Kaku Gothic New 500 / 700 | `font-sans` (predefinito) | tutto il resto |

| Ruolo | Dimensione |
|---|---|
| Titolo pagina (`PageHeader`) | 42px |
| Titolo grande in Home | 46px |
| Sezione (`SectionHeading`) | 24px |
| Testo | 15px |
| Secondario | 14px, 13px sotto le locandine |

- Shippori Antique ha un solo peso: niente `font-bold` insieme a `font-display`.
- `tabular-nums` sui numeri che cambiano.
- Con `line-clamp` sui titoli grandi serve `pb-1.5`, altrimenti le code di g e y vengono tagliate.

---

## 4. Layout

- **Barra in alto** (`titlebar.tsx`): 60px, con logo, indietro/avanti, ricerca, pulsanti finestra.
- **Menu** (`sidebar/nav-main.tsx`): colonna di icone da 76px, che si apre a 220px **sopra** la
  pagina al passaggio del mouse o con la tastiera. La pagina non si sposta.
- **Contenitore pagina**: sempre `PAGE_CLASS` da `page-header.tsx`.

---

## 5. Raggio e livelli

Raggio unico, 3px (`--radius`). Niente `rounded-xl` o `rounded-full`.

| Livello | z |
|---|---|
| Canvas shader | `1` |
| Confronto shader | `2` |
| Controlli player | `10` (**non coprire**, §8) |
| Parti sopra il player | `20` |
| Pulsanti finestra nel player, errori | `30` |
| Menu a tendina | `120` |

---

## 6. Componenti

| Componente | Ruolo |
|---|---|
| `koma/halftone-image.tsx` | immagine a retino, a colori quando si passa su `group/koma` |
| `koma/halftone-filters.tsx` | i filtri SVG del retino, montati una volta in `app.tsx` |
| `koma/progress-line.tsx` | linea di avanzamento |
| `koma/window-controls.tsx` | pulsanti finestra (solo Windows) |
| `continue-panels.tsx` | apertura della Home, da una a tre vignette |
| `episode-grid.tsx` | episodi della serie, tutti della stessa misura |
| `koma/hover-overlay.tsx` | retino viola e tassello play / apri sulle immagini |
| `koma/page-transitions.tsx` | animazioni di cambio pagina (§7) |
| `episode-card.tsx`, `show-grid.tsx` | episodio e locandina |
| `page-header.tsx`, `section-heading.tsx` | titoli. **Usare sempre** |

### 6.1 Classi di forma (`styles/global.css`)

| Classe | Effetto |
|---|---|
| `.oa-slant` | fondo obliquo, testo dritto. `--oa-slant-fill`, `--oa-slant-fill-hover`, `--oa-slant-border` |
| `.oa-cut` | miniatura tagliata in obliquo, misura in `--cut` |
| `.oa-mark` | trattino obliquo della voce attiva |
| `.oa-range` | cursore, riempito con `rangeFill()` da `lib/utils.ts` |

### 6.2 Episodi

Numero e stato stanno sempre nello stesso angolo dell'immagine, con il titolo sotto. Un episodio
visto ha **tre** segnali: etichetta viola "Watched", immagine grigia, titolo attenuato. Le misure
diverse da una scheda all'altra sono state provate e tolte: rendevano la lista difficile da leggere.

### 6.3 Il retino

È calcolato sul momento con filtri CSS e SVG, quindi funziona con qualunque immagine, anche da
altri siti: non servono canvas né CORS. L'immagine passa in grigio, si schiariscono i mezzi toni e si
rinforzano i contorni, poi si sovrappone una trama di punti e una soglia decide cosa è inchiostro.
Costa a ogni ridisegno: va usato per poche vignette grandi, **non per le griglie di locandine**.

---

## 7. Movimento

Solo CSS in `styles/global.css`, nessuna libreria. Curva comune: `--ease-koma`.

### 7.1 Risposta al mouse

| Elemento | Classe | Effetto |
|---|---|---|
| Immagini cliccabili | `HoverOverlay` + `.oa-zoom` | zoom, punti viola che salgono, tassello obliquo |
| Vignette della Home | `HoverOverlay plain` | retino che torna a colori, tassello |
| Righe (Cronologia, episodi nel player) | `.oa-row` | fondo obliquo che entra da sinistra |
| Pulsanti quieti | `.oa-wipe` | come sopra; colore in `--oa-wipe` |
| Schede | `.oa-tab-line` | sottolineatura che cresce da sinistra |
| Voci di menu | `.oa-menu-item` | fondo obliquo |

L'elemento che contiene un `HoverOverlay` deve avere la classe `group`.

### 7.2 Menu a tendina

`.oa-menu` srotola il menu lungo un bordo obliquo, poi entrano le voci una alla volta.

### 7.3 Cambio di pagina

`koma/page-transitions.tsx` avvolge il navigatore del router, quindi vale per link, `navigate()` e
pulsante indietro: **le pagine nuove non devono fare nulla**. Usa le view transition del browser e
scrive il tipo in `data-nav` su `<html>`:

- `section`: la pagina nuova si scopre con un taglio obliquo, il segno del menu scorre;
- `play`: il player cresce dalla miniatura premuta. L'elemento premuto deve stare in un
  `data-play-scope` che contiene l'immagine con `data-play-origin`;
- `close`: il player viene tagliato via verso destra.
- `theme`: notte e giorno si danno il cambio come una pagina girata (`theme-helper.ts`).

### 7.4 La pagina viva

Tutto in `components/koma/`. Fuori dal player, dove serve solo a caricare, niente si muove sopra il video.

| Pezzo | Cosa fa |
|---|---|
| `Intro` | la pagina si apre in due, una volta per avvio |
| `InkField` | punti di retino sotto il puntatore, anello a ogni clic, un'onda lenta ogni tanto |
| `PointerLife` | inclina le copertine (`.oa-tilt`), sposta le vignette, linee d'impatto alla pressione |
| `Reveal` | le sezioni entrano quando si scorre |
| `InkImage` | le immagini arrivano in grigio e prendono colore |
| `SpeedLines` | linee di concentrazione mentre lo streaming carica |
| `ContinuePanels` | una vignetta alla volta prende vita a colori |
| `EmptyState` | da usare per ogni pagina vuota: dentro c'è un baule, `MimicChest` |

I disegni su canvas si fermano quando non c'è nulla da mostrare e non partono se le animazioni sono spente.

### 7.5 Easter egg

In `components/easter-eggs/`. Le parole si digitano ovunque fuori dal player; la scena parte anche la
prima volta, per ogni avvio, che si apre la pagina della serie.

| Serie | Parole | Scena |
|---|---|---|
| Frieren | `frieren` | campo di fiori |
| Steins;Gate | `el psy kongroo`, `steinsgate`, `steins;gate`, `1.048596` | misuratore di divergenza |
| Darling in the Franxx | `002`, `zero two`, `darling` | due uccelli, accento rosso finché non si riscrive |

Disegni originali: non aggiungere immagini o loghi delle serie. Le scene non bloccano i clic.

Audio (`easter-egg-sound.ts`): la musica dura quanto la scena (`SCENE_TIMES`), la battuta è estratta a
sorte come da un mazzo: stessa probabilità, nessuna si ripete prima delle altre. Una battuta lunga
allunga la scena. L'app include musiche, battute e le tracce intere da cui sono tratte in
`desktop/easter-eggs/` (le tracce intere stanno in `originali/` e non vengono lette). Restano opere
dei rispettivi titolari e non sono coperte dalla AGPL: vedi `NOTICE`. Se la persona mette dei file in
`%APPDATA%/<app>/easter-eggs/<serie>/`, quelli sostituiscono per quella scena il set incluso; una
build avviata da `desktop/out` legge `desktop/easter-eggs` quando non ce ne sono. `song.mp3` (o
`song 1m29.mp3` per partire da 1:29) è la musica, ogni altro file è una battuta e il suo nome è il
testo mostrato. Senza canzone l'app suona la musica originale di `scene-music.ts`; senza battute
mostra solo il testo.

### 7.6 Regole

- Hover sotto i 300ms, cambi di pagina sotto i 500ms.
- Animare `transform`, `opacity` e `clip-path`, non proprietà che spostano il resto.
- Opzioni > Animations (`lib/motion.ts`): On (predefinito), System, Off. Decide `data-motion` su `<html>`,
  che toglie i movimenti e lascia i cambi di colore. Nel codice usare `prefersReducedMotion()` o
  `useReducedMotion()`, mai la media query: Windows la attiva a chiunque spenga gli effetti del desktop.

---

## 8. Player video

Il player è un sottosistema separato con vincoli propri. **Leggere prima di
modificare** — ci sono state regressioni qui.

### Vincoli non negoziabili

1. **L'elemento `<video>` non va sostituito.** Skin `@videojs/react`, controlli e
   `<track>` sottotitoli dipendono da lui.
2. **`requestFullscreen` promuove il root del player.** Qualunque cosa fuori da
   quell'elemento **smette di essere renderizzata** in fullscreen. Il canvas Anime4K
   è montato con un **React portal** dentro il player proprio per questo.
3. **I controlli sono a `z-index: 10`.** Il canvas shader a `z-index: 1`. Se il
   canvas sale a 10, copre la barra: resta cliccabile ma invisibile.
4. **videojs mostra i controlli su `pointermove` del container.** Il canvas deve
   stare *dentro* quel container, altrimenti è una zona morta e la barra non
   ricompare.
5. **Lo scrim `.media-overlay` è disattivato** (`display: none`): scuriva il video
   quando comparivano i controlli.

### Aspetto

- La barra non è un pannello: sta sull'immagine, sopra un gradiente alto quanto i controlli. La
  linea del tempo occupa tutta la larghezza, i pulsanti stanno sotto
  (`components/player/videojs-react-player.css`).
- L'avanzamento è sempre `#b994db`, anche di giorno: dietro c'è il video, che è scuro.
- In alto, host, shader, qualità e sottotitoli sono solo testo con una freccia.
- `/watch` non ha la barra del titolo: i pulsanti della finestra e la zona per trascinarla sono
  sopra l'elenco episodi. Sotto i 1024px l'elenco passa sotto il video e i pulsanti vanno
  nell'angolo.
- `LIST_ROW_SIZE` in `watch-episode-sidebar.tsx` deve seguire l'altezza della riga (miniatura 74px).
- I sottotitoli si alzano di 5.5rem quando compaiono i controlli, che sono su due righe.

### Anime4K

- Preset: `off`, A, B, C, A+A, B+B. Default **`off`**.
- Il canvas ha sempre un pixel per ogni pixel dello schermo occupato dall'immagine (bande nere
  escluse), allineato alla griglia fisica: `shared/video-box.ts`. Non esiste una scelta della
  risoluzione di uscita: qualunque altra misura verrebbe riscalata dal browser.
- Quando la finestra cambia misura si ricrea solo l'ultimo passaggio (`renderer/lib/resampler.ts`),
  non lo shader. Gli shader lavorano sempre a 2x.
- Contestualizzato in `renderer/lib/anime4k-webgpu-renderer.ts`; il ciclo di rendering è in
  `renderer/lib/shader-render-loop.ts`.
- Preset ArtCNN in `renderer/lib/artcnn/`: `artcnn` (neutro) e `artcnn-sharp` usano
  solo la rete ArtCNN. `artcnn-smart` è una catena a parte: `clean-source.ts` (toglie
  rumore, sfarfallio e sbavature di colore della compressione), HurrDeblur (toglie la
  sfocatura) tenuto da `focus-blend.ts` solo dove il disegno è a fuoco, AnimeJaNai V3
  (ingrandisce), `adaptive-sharpen.ts` (rifinisce i contorni disegnati). Le linee già
  spesse e gli incroci non vengono scuriti, per non perdere il colore. Le due reti
  passano da `compact-pass.ts`. AnimeJaNai è CC BY-NC-SA: niente uso commerciale.
- I pesi di ArtCNN si rigenerano con `scripts/convert-artcnn.py`, quelli delle altre
  due reti con `scripts/convert-compact.py`.
- Il confronto prima/dopo è disegnato nell'ultimo pass, non con due elementi sovrapposti:
  così le due metà mostrano sempre lo stesso fotogramma.
- "Save frame" scrive sorgente, prima, dopo e impostazioni in `Immagini/animePLUS`.

---

## 9. Convenzioni di codice

- **Import alias**: `@/renderer/...`, `@/shared/...`, `@/main/...`
- **Tipi condivisi** in `src/shared/types.d.ts` e file affiancati
- **Commenti**: spiegano *perché*, non *cosa*. Ogni scelta non ovvia ha il suo
- **Nomi file**: `kebab-case.tsx`
- **Stato**: `useState` locale; IPC per la persistenza
- **Hook**: prefisso `use-`, un file per hook in `renderer/hooks/`

---

## 10. Cosa manca / da rivedere

| Elemento | Stato |
|---|---|
| **Lingua** | I testi dell'interfaccia sono in inglese |
| **macOS** | Barra e player lasciano spazio ai pulsanti di sistema, ma non è stato provato |
| **Alto contrasto** | Non supportato (`prefers-contrast`) |
| **Finestre strette** | Il player regge a 900px, la Home a 1100px. Sotto non è provato |

---

## 11. Come verificare una modifica

L'app **non** va giudicata a occhio dal codice: gli screenshot reali hanno rivelato
problemi invisibili leggendo i file (copertine tagliate, testo troncato).

```powershell
cd D:\animePLUS\animePLUS-main\desktop
npx tsc --noEmit -p tsconfig.json        # deve dare 0 errori

$env:NODE_ENV='production'
npx electron-forge package --platform=win32 --arch=x64
# output: out\animePLUS-win32-x64\animePLUS.exe
```

> **Trappola:** `npm start` avvia un dev server che **muore col processo padre**,
> rendendo impossibile l'automazione. Per verificare in modo affidabile usare la
> build pacchettizzata (autocontenuta) lanciata come processo distaccato.

### Checklist prima di committare

1. `npx tsc --noEmit` → 0 errori
2. Build pacchettizzata completata
3. Screenshot della schermata toccata, confrontato col precedente
4. Nessun colore scritto a mano (eccetto semantici)
5. Provate la versione notte e quella giorno
6. Animazioni disattivabili (§7)
