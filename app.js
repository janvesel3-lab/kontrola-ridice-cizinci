'use strict';

// Klíče, pod kterými si aplikace pamatuje stav v telefonu (jen v tomto zařízení).
// Ukládá se POUZE: který scénář běží, na kterém kroku jste, jaké volby jste zvolili
// a zadaná čísla (např. výsledky dechových zkoušek) – bez jména či jiných údajů o řidiči.
// Nic se nikam neodesílá. „Nová kontrola“ vše smaže.
const KLIC_STAV = 'cizinci-stav';
const KLIC_MOTIV = 'cizinci-motiv';

let data = null;   // obsah souboru data.json
let stav = null;   // { scenar, aktualni, historie: [{ krok, volba, vysvetleni }], hodnoty: {}, hotovo }

const obsah = document.getElementById('obsah');
const nadpis = document.getElementById('nadpis');
const tlacitkoDomu = document.getElementById('tlacitko-domu');
const tlacitkoMotiv = document.getElementById('tlacitko-motiv');

// ---------- Pomocné funkce ----------

// Vytvoří HTML prvek. Text se vkládá bezpečně přes textContent.
function prvek(znacka, trida, text) {
  const el = document.createElement(znacka);
  if (trida) el.className = trida;
  if (text !== undefined) el.textContent = text;
  return el;
}

function tlacitko(text, trida, akce) {
  const b = prvek('button', 'tlacitko ' + (trida || ''), text);
  b.type = 'button';
  b.addEventListener('click', akce);
  return b;
}

function nactiZPameti(klic) {
  try { return localStorage.getItem(klic); } catch (e) { return null; }
}

function ulozDoPameti(klic, hodnota) {
  try {
    if (hodnota === null) localStorage.removeItem(klic);
    else localStorage.setItem(klic, hodnota);
  } catch (e) { /* paměť nedostupná – aplikace funguje i bez ní */ }
}

function ulozStav() {
  ulozDoPameti(KLIC_STAV, stav ? JSON.stringify(stav) : null);
}

function najdiScenar(id) {
  return data.scenare.find(s => s.id === id);
}

// Kam lze z kroku pokračovat (seznam id dalších kroků).
function nasledujici(krok) {
  if (krok.konec) return [];
  if (krok.vetve) return krok.vetve.flatMap(v => v.pravidla ? v.pravidla.map(p => p.dalsi) : [v.dalsi]);
  if (krok.pravidla) return krok.pravidla.map(p => p.dalsi);
  if (krok.dalsi) return [krok.dalsi];
  return [];
}

// ---------- Čísla a pravidla ----------
// Čísla se interně počítají v setinách (0,45 -> 45), aby nevznikaly chyby zaokrouhlení.

// "0,45" nebo "0.45" -> 45; neplatný zápis -> null
function prectiCislo(text) {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}

// 45 -> "0,45"
function formatCislo(setiny) {
  return (setiny / 100).toFixed(2).replace('.', ',');
}

// Vyhodnotí jednu podmínku (viz _navod v data.json).
// Vrací { splneno, text }, nebo null, když potřebná hodnota ještě nebyla zadána.
function vyhodnotPodminku(p, jednotka = '') {
  const hodnoty = (p.hodnoty || []).map(n => stav.hodnoty[n]);
  const uvod = p.popis ? p.popis + ': ' : '';
  if (p.podminka === 'zadano') {
    const splneno = hodnoty.every(h => h !== undefined);
    return { splneno, text: uvod + (splneno ? 'zadáno' : 'nezadáno') };
  }
  if (hodnoty.some(h => h === undefined)) return null;

  if (p.podminka === 'vsechny_do') {
    const mez = Math.round(p.mez * 100);
    const splneno = hodnoty.every(h => h <= mez);
    return { splneno, text: uvod + (splneno
      ? `do ${formatCislo(mez)}${jednotka}`
      : (hodnoty.length > 1 ? 'aspoň jedna ' : '') + `nad ${formatCislo(mez)}${jednotka}`) };
  }
  if (p.podminka === 'nad') {
    const mez = Math.round(p.mez * 100);
    const splneno = hodnoty.every(h => h > mez);
    return { splneno, text: uvod + `${splneno ? 'NAD' : 'do'} ${formatCislo(mez)}${jednotka}` };
  }
  if (p.podminka === 'v_rozmezi') {
    const od = Math.round(p.od * 100);
    const doMeze = Math.round(p.do * 100);
    const splneno = hodnoty.every(h => h >= od && h <= doMeze);
    return { splneno, text: uvod + `${splneno ? 'V ROZMEZÍ' : 'mimo rozmezí'} ` +
      `${formatCislo(od)}–${formatCislo(doMeze)}${jednotka}` };
  }
  if (p.podminka === 'je_nastaveno') {
    const splneno = stav.priznaky.includes(p.priznak);
    return { splneno, text: uvod + (splneno ? 'ano' : 'ne') };
  }
  if (p.podminka === 'rozdil_nad') {
      const [a, b] = hodnoty;
      const zaklad = p.vztazeno_k === 'nizsi' ? Math.min(a, b)
        : p.vztazeno_k === 'prvni' ? a
        : p.vztazeno_k === 'druha' ? b
        : Math.max(a, b);
    const rozdil = Math.abs(a - b);
    const splneno = rozdil * 100 > p.procent * zaklad;
    const procenta = zaklad
      ? (Math.round(rozdil * 1000 / zaklad) / 10).toString().replace('.', ',') + ' %'
      : (rozdil ? 'nelze spočítat (základ 0)' : '0 %');
    return { splneno, text: `${uvod}${procenta} – ${splneno ? 'PŘESAHUJE' : 'nepřesahuje'} ${p.procent} %` };
  }
  return null;
}

// Projde pravidla kroku popořadě; první splněné určí další krok.
// Vrací { dalsi, vysvetleni: [texty pro seznam hotových kroků], nastavit: [příznaky] }.
// "krok" může být i tlačítko větve, které má vlastní "pravidla".
function vyhodnotPravidla(krok) {
  const j = krok.vstup?.jednotka || krok.jednotka;
  const jednotka = j ? ' ' + j : '';
  const vysvetleni = [];
  for (const p of krok.pravidla) {
    if (p.podminka === 'vzdy') return { dalsi: p.dalsi, vysvetleni, nastavit: p.nastavit };
    const vysledek = vyhodnotPodminku(p, jednotka);
    if (!vysledek) continue; // hodnota ještě nebyla zadána
    // Nesplněné příznaky nevypisovat – jen by zbytečně plnily seznam hotových kroků
    if (vysledek.splneno || p.podminka !== 'je_nastaveno') vysvetleni.push(vysledek.text);
    if (vysledek.splneno) return { dalsi: p.dalsi, vysvetleni, nastavit: p.nastavit };
  }
  return { dalsi: null, vysvetleni };
}

// Text může být obyčejný řetězec, nebo seznam variant [{ "text", "kdyz": {podmínka} }, ...].
// Použije se první varianta, jejíž podmínka platí; varianta bez "kdyz" platí vždy.
function textPodleStavu(t) {
  if (!Array.isArray(t)) return t;
  const v = t.find(x => !x.kdyz || vyhodnotPodminku(x.kdyz)?.splneno === true);
  return v ? v.text : '';
}

// ---------- Úkoly uvnitř kroku ----------
// Úkol je text, nebo { "text": ..., "skryt_kdyz": {podmínka}, "skryto_text": ... }.

function textUkolu(u) {
  return typeof u === 'string' ? u : u.text;
}

function jeUkolSkryty(u) {
  if (typeof u === 'string') return false;
  if (u.jen_kdyz && vyhodnotPodminku(u.jen_kdyz)?.splneno !== true) return true;
  return !!u.skryt_kdyz && vyhodnotPodminku(u.skryt_kdyz)?.splneno === true;
}

// Kolik viditelných úkolů aktuálního kroku ještě není odškrtnutých.
function zbyvaUkolu(krok) {
  const hotove = stav.ukoly[stav.aktualni] || [];
  return (krok.ukoly || []).filter((u, i) => !jeUkolSkryty(u) && !hotove.includes(i)).length;
}

function vykresliUkoly(karta, krok) {
  const hotove = new Set(stav.ukoly[stav.aktualni] || []);
  const seznam = prvek('div', 'ukoly');
  krok.ukoly.forEach((u, i) => {
    if (jeUkolSkryty(u)) {
      if (u.skryto_text) seznam.append(prvek('div', 'ukol ukol-skryty', u.skryto_text));
      return;
    }
    const radek = prvek('button', 'ukol');
    radek.type = 'button';
    radek.setAttribute('role', 'checkbox');
    const znacka = prvek('span', 'ukol-znacka');
    radek.append(znacka, prvek('span', 'ukol-text', textUkolu(u)));
    const ukaz = () => {
      const zaskrtnuto = hotove.has(i);
      radek.classList.toggle('ukol-hotovo', zaskrtnuto);
      radek.setAttribute('aria-checked', String(zaskrtnuto));
      znacka.textContent = zaskrtnuto ? '✓' : '';
    };
    radek.addEventListener('click', () => {
      if (hotove.has(i)) hotove.delete(i); else hotove.add(i);
      stav.ukoly[stav.aktualni] = [...hotove];
      ulozStav();
      ukaz();
    });
    ukaz();
    seznam.append(radek);
  });
  karta.append(seznam);
}

// Kolik kroků nejvýše ještě zbývá od daného kroku do konce (včetně něj).
function zbyvaKroku(scenar, id, navstivene = new Set()) {
  const krok = scenar.kroky[id];
  if (!krok || navstivene.has(id)) return 0;
  navstivene.add(id);
  const dalsi = nasledujici(krok).map(n => zbyvaKroku(scenar, n, new Set(navstivene)));
  return 1 + (dalsi.length ? Math.max(...dalsi) : 0);
}

// Potvrzovací okno s velkými tlačítky. Vrací Promise<true/false>.
function potvrdit(text) {
  const dialog = document.getElementById('dialog-potvrzeni');
  document.getElementById('dialog-text').textContent = text;
  return new Promise(resolve => {
    const ano = document.getElementById('dialog-ano');
    const ne = document.getElementById('dialog-ne');
    function hotovo(vysledek) {
      ano.onclick = ne.onclick = dialog.oncancel = null;
      dialog.close();
      resolve(vysledek);
    }
    ano.onclick = () => hotovo(true);
    ne.onclick = () => hotovo(false);
    dialog.oncancel = (e) => { e.preventDefault(); hotovo(false); };
    dialog.showModal();
  });
}

// ---------- Světlý / tmavý režim ----------

function nastavMotiv(motiv) {
  document.documentElement.dataset.theme = motiv;
  tlacitkoMotiv.textContent = motiv === 'dark' ? '☀' : '☾';
  document.querySelector('meta[name="theme-color"]')
    .setAttribute('content', motiv === 'dark' ? '#11151c' : '#f3f5f8');
}

tlacitkoMotiv.addEventListener('click', () => {
  const novy = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  nastavMotiv(novy);
  ulozDoPameti(KLIC_MOTIV, novy);
});

// ---------- Obrazovky ----------

let odpocetCasovac = null;
let historieOtevrena = false; // je rozbalený seznam hotových kroků?

function vykresli() {
  clearInterval(odpocetCasovac);
  obsah.replaceChildren();
  obsah.style.paddingBottom = '';
  document.querySelector('.spodni')?.remove();
  window.scrollTo(0, 0);
  if (vyhledavac) vykresliVyhledavac();
  else if (stav) vykresliKontrolu();
  else vykresliUvod();
}

// ---------- Vyhledávač přestupků (data v prestupky.json) ----------

let prestupky = null;     // obsah souboru prestupky.json (načte se až při prvním otevření)
let vyhledavac = false;   // je otevřená obrazovka vyhledávače?
let hledanyText = '';

// "Chodec Bez" → "chodec bez" (malá písmena, bez háčků a čárek)
function bezDiakritiky(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Zkrácený základ slova, aby se našlo i jiné tvarování: "prvků" najde "prvky", "chodce" najde "chodec".
function zakladSlova(s) {
  return s.length <= 4 ? s : s.slice(0, Math.max(4, s.length - 2));
}

async function nactiPrestupky() {
  const odpoved = await fetch('prestupky.json');
  const d = await odpoved.json();
  for (const p of d.prestupky) {
    p._nazev = bezDiakritiky(p.nazev).split(/[^a-z0-9]+/).filter(Boolean);
    p._slova = bezDiakritiky([p.nazev, p.klic, p.popis, p.porusene].join(' ')).split(/[^a-z0-9]+/).filter(Boolean);
  }
  prestupky = d;
}

// Vrátí přestupky seřazené podle toho, kolik hledaných slov obsahují.
function hledejPrestupky(text) {
  const cela = bezDiakritiky(text).split(/[^a-z0-9]+/).filter(Boolean);
  if (!cela.length) return [];
  const vysledky = [];
  for (const p of prestupky.prestupky) {
    let shod = 0, body = 0;
    for (const w of cela) {
      const h = zakladSlova(w);
      if (p._slova.some(s => s.startsWith(h))) {
        shod++;
        body += p._nazev.some(s => s.startsWith(h)) ? 3 : 1;
        if (p._slova.includes(w)) body += 2;  // přesně stejné slovo = lepší shoda
      }
    }
    if (shod) vysledky.push({ p, shod, body });
  }
  if (!vysledky.length) return [];
  // Zobrazí jen přestupky, které obsahují nejvíc hledaných slov (ostatní by byly „šum“).
  const nejvic = Math.max(...vysledky.map(v => v.shod));
  return vysledky.filter(v => v.shod === nejvic).sort((a, b) => b.body - a.body).map(v => v.p);
}

function otevriVyhledavac() {
  vyhledavac = true;
  vykresli();
}

function vykresliVyhledavac() {
  nadpis.textContent = 'Vyhledat přestupek';
  tlacitkoDomu.hidden = false;
  if (!prestupky) {
    obsah.append(prvek('p', 'info', 'Načítám…'));
    nactiPrestupky().then(() => { if (vyhledavac) vykresli(); }).catch(() => {
      obsah.replaceChildren(prvek('p', 'pozor',
        'Nepodařilo se načíst soubor prestupky.json. Zkontrolujte, že v něm není chyba (např. chybějící nebo přebývající čárka).'));
    });
    return;
  }
  const pole = document.createElement('input');
  pole.type = 'search';
  pole.className = 'hledat-pole';
  pole.id = 'hledat-pole';
  pole.placeholder = 'Např. chodec bez reflexních prvků';
  pole.autocomplete = 'off';
  pole.value = hledanyText;
  const vysledky = prvek('div', 'vysledky');
  pole.addEventListener('input', () => {
    hledanyText = pole.value;
    vykresliVysledky(vysledky);
  });
  obsah.append(pole, vysledky);
  vykresliVysledky(vysledky);
  pole.focus();
}

function vykresliVysledky(misto) {
  misto.replaceChildren();
  if (!hledanyText.trim()) {
    misto.append(prvek('p', 'info',
      'Napište, co se stalo – např. „chodec bez“, „pás“, „telefon“, „parkování přechod“, „rychlost 30“.'));
    misto.append(prvek('p', 'info', 'Zdroj: ' + prestupky.verze_zakona + '. Údaje vždy ověřte.'));
    return;
  }
  const nalezene = hledejPrestupky(hledanyText);
  if (!nalezene.length) {
    misto.append(prvek('p', 'info', 'Nic nenalezeno. Zkuste jiné nebo kratší slovo.'));
    return;
  }
  misto.append(prvek('p', 'info', 'Nalezeno: ' + nalezene.length));
  for (const p of nalezene) misto.append(kartaPrestupku(p));
  misto.append(prvek('p', 'pravni',
    'Způsobil-li přestupek dopravní nehodu, horní hranice pokuty ve správním řízení se zdvojnásobuje (§ 125c odst. 8). ' +
    'Přestupek, za který se ukládá zákaz činnosti, nelze projednat příkazem na místě (§ 125e odst. 2).'));
}

function kartaPrestupku(p) {
  const s = prestupky.sazby[p.sazba] || {};
  // Bez pole "zakon" jde o zákon o silničním provozu.
  const zakonPorusene = ' ' + (p.zakon || 'zák. č. 361/2000 Sb.');
  const zakonSazby = ' ' + (s.zakon || 'zák. č. 361/2000 Sb.');
  const karta = prvek('div', 'prestupek');
  karta.append(prvek('h2', '', p.nazev));
  // Dopravní značky (obrázky ve složce znacky/, např. "B 24a" → znacky/B24a.png)
  if (p.znacky && p.znacky.length) {
    const rada = prvek('div', 'znacky');
    for (const kod of p.znacky) {
      const z = prvek('figure', 'znacka');
      const img = document.createElement('img');
      img.src = 'znacky/' + kod.replace(/\s+/g, '') + '.png';
      img.alt = kod;
      img.loading = 'lazy';
      z.append(img, prvek('figcaption', '', kod + ' ' + (prestupky.znacky?.[kod] || '')));
      rada.append(z);
    }
    karta.append(rada);
  }
  karta.append(prvek('p', '', p.popis));

  function radek(stitek, hodnota, trida) {
    const r = prvek('div', 'prestupek-radek ' + (trida || ''));
    r.append(prvek('span', 'stitek', stitek), prvek('span', '', hodnota));
    karta.append(r);
  }
  radek('Porušení:', p.porusene + (p.porusene.startsWith('§') ? zakonPorusene : ''));
  if (p.znacky && p.znacky.length && p.porusene.includes('§ 4 písm. c)')) {
    radek('Dopravní značka:', p.znacky.join(', ') + ' (vyhl. č. 294/2015 Sb.)');
  }
  radek('Kvalifikace:', (s.kvalifikace || '?') + zakonSazby);
  if (s.prikaz) radek('Příkaz na místě:', s.prikaz, 'prestupek-prikaz');
  else radek('Příkaz na místě:', 'NELZE – oznámit správnímu orgánu', 'prestupek-nelze');
  radek('Správní řízení:', s.pokuta || '?');
  if (s.zakaz) radek('Zákaz činnosti:', s.zakaz);
  if (s.domluva) radek('Domluva:', 'lze vyřešit domluvou (§ 125e odst. 2)');
  if (p.poznamka) karta.append(prvek('p', 'pozor', p.poznamka));
  return karta;
}

function vykresliUvod() {
  nadpis.textContent = 'Kontrola řidiče – cizinci';
  tlacitkoDomu.hidden = true;
  obsah.append(prvek('p', 'info', 'Vyberte scénář:'));
  for (const s of data.scenare) {
    const b = tlacitko('', 'scenar', () => zacniScenar(s.id));
    b.append(prvek('span', '', s.nazev), prvek('small', '', s.popis || ''));
    obsah.append(b);
  }
  const h = tlacitko('', 'scenar tlacitko-vedlejsi', otevriVyhledavac);
  h.append(prvek('span', '', '🔍 Vyhledat přestupek'),
    prvek('small', '', 'Porušené ustanovení, kvalifikace a pokuta příkazem na místě'));
  obsah.append(h);
}

function zacniScenar(id) {
  const s = najdiScenar(id);
  stav = { scenar: id, aktualni: s.start, historie: [], hodnoty: {}, ukoly: {}, priznaky: [], hotovo: false };
  ulozStav();
  vykresli();
}

function vykresliKontrolu() {
  const scenar = najdiScenar(stav.scenar);
  nadpis.textContent = scenar.nazev;
  tlacitkoDomu.hidden = false;

  // Ukazatel postupu
  const hotovych = stav.historie.length;
  const zbyva = stav.hotovo ? 0 : zbyvaKroku(scenar, stav.aktualni);
  const celkem = hotovych + zbyva;
  const procent = celkem ? Math.round((hotovych / celkem) * 100) : 100;
  const postup = prvek('div', 'postup');
  postup.append(prvek('div', 'postup-text',
    stav.hotovo ? `Hotovo: všech ${hotovych} kroků` : `Hotovo ${hotovych} z ${celkem} kroků`));
  const pruh = prvek('div', 'postup-pruh');
  const vypln = prvek('div');
  vypln.style.width = procent + '%';
  pruh.append(vypln);
  postup.append(pruh);
  obsah.append(postup);

  // Spodní lišta na dosah palce – tlačítka aktuálního kroku
  const spodni = prvek('div', 'spodni');
  let pole = null; // pole pro zadání čísla, pokud ho krok má

  // Aktuální krok
  if (!stav.hotovo) {
    const krok = scenar.kroky[stav.aktualni];
    const karta = prvek('section', 'krok');
    karta.append(prvek('h2', '', krok.nazev));
    if (krok.text) karta.append(prvek('p', '', krok.text));
    if (krok.cekat_minut) karta.append(vykresliOdpocet(krok.cekat_minut));
    if (krok.ukoly) vykresliUkoly(karta, krok);

    // Před přechodem dál: pokud nejsou odškrtnuté všechny úkoly, zeptat se.
    const dal = (akce) => async () => {
      const zbyva = zbyvaUkolu(krok);
      if (zbyva && !(await potvrdit(`Neodškrtnuté úkoly: ${zbyva}. Přesto pokračovat?`))) return;
      akce();
    };
    if (krok.pozor) {
      const p = prvek('div', 'pozor');
      p.append(prvek('span', 'stitek', '⚠ Pozor: '), document.createTextNode(krok.pozor));
      karta.append(p);
    }
    const odkaz = textPodleStavu(krok.pravniOdkaz);
    if (odkaz) {
      const p = prvek('div', 'pravni');
      p.append(prvek('span', 'stitek', '§ Právní odkaz: '), document.createTextNode(odkaz));
      karta.append(p);
    }
    if (krok.vstup) {
      pole = vykresliVstup(karta, krok);
      const potvrd = () => {
        const setiny = prectiCislo(pole.value);
        if (setiny === null) {
          karta.querySelector('.vstup-chyba').hidden = false;
          pole.focus();
          return;
        }
        potvrdHodnotu(krok, setiny);
      };
      pole.addEventListener('keydown', (e) => { if (e.key === 'Enter') potvrd(); });
      spodni.append(tlacitko('✓ Potvrdit výsledek', 'tlacitko-uspech', potvrd));
    } else if (krok.vetve) {
      spodni.append(prvek('div', 'spodni-popis', 'Výsledek:'));
      for (const v of krok.vetve) {
        spodni.append(tlacitko(v.popis, '', dal(() => {
          if (!v.pravidla) return dokonciKrok(v.popis, v.dalsi, null, v.nastavit);
          // Tlačítko s vlastními pravidly – kam dál, rozhodnou čísla a příznaky
          const { dalsi, vysvetleni, nastavit } = vyhodnotPravidla(v);
          dokonciKrok(v.popis, dalsi, vysvetleni, [...(v.nastavit || []), ...(nastavit || [])]);
        })));
      }
    } else if (krok.konec) {
      spodni.append(tlacitko('✓ Ukončit postup', 'tlacitko-uspech', dal(() => dokonciKrok(null, null))));
    } else if (krok.pravidla) {
      spodni.append(tlacitko('✓ Hotovo – další krok', 'tlacitko-uspech', dal(() => {
        const { dalsi, vysvetleni, nastavit } = vyhodnotPravidla(krok);
        dokonciKrok(null, dalsi, vysvetleni, nastavit);
      })));
    } else {
      spodni.append(tlacitko('✓ Hotovo – další krok', 'tlacitko-uspech', dal(() => dokonciKrok(null, krok.dalsi))));
    }
    obsah.append(karta);
  } else {
    const karta = prvek('section', 'krok');
    karta.append(prvek('h2', '', '✓ Kontrola dokončena'));
    karta.append(prvek('p', '', 'Pro dalšího řidiče stiskněte „Nová kontrola“.'));
    obsah.append(karta);
    spodni.append(tlacitko('Nová kontrola', '', novaKontrola));
  }

  // Vedlejší tlačítka pod kartou
  const radek = prvek('div', 'radek');
  const zpet = tlacitko('↶ Krok zpět', 'tlacitko-vedlejsi', krokZpet);
  zpet.disabled = hotovych === 0;
  radek.append(zpet, tlacitko('Nová kontrola', 'tlacitko-vedlejsi tlacitko-cervene', novaKontrola));
  obsah.append(radek);

  // Seznam hotových kroků – sbalený, rozbalí se klepnutím (nejnovější nahoře)
  if (hotovych) {
    const sekce = prvek('details', 'hotove');
    sekce.open = historieOtevrena;
    sekce.addEventListener('toggle', () => { historieOtevrena = sekce.open; });
    sekce.append(prvek('summary', '', `Hotové kroky (${hotovych})`));
    const seznam = prvek('ol');
    for (const h of [...stav.historie].reverse()) {
      const li = prvek('li');
      const popis = prvek('div');
      popis.append(prvek('span', '', scenar.kroky[h.krok]?.nazev || h.krok));
      if (h.volba) popis.append(prvek('span', 'volba', 'Výsledek: ' + h.volba));
      if (h.ukoly) popis.append(prvek('span', 'volba', 'Odškrtnuto: ' + h.ukoly));
      for (const v of h.vysvetleni || []) popis.append(prvek('span', 'volba', '→ ' + v));
      li.append(prvek('span', 'fajfka', '✓'), popis);
      seznam.append(li);
    }
    sekce.append(seznam);
    obsah.append(sekce);
  }

  document.body.append(spodni);
  // Odsazení obsahu, aby ho spodní lišta nepřekrývala
  obsah.style.paddingBottom = (spodni.offsetHeight + 24) + 'px';
  if (pole) pole.focus(); // rovnou otevře klávesnici
}

// Odpočet čekací doby od dokončení předchozího kroku (např. 5 minut mezi zkouškami).
function vykresliOdpocet(minut) {
  const el = prvek('div', 'odpocet');
  const zacatek = stav.historie.at(-1)?.cas;
  if (!zacatek) return el;
  const konec = zacatek + minut * 60000;
  const aktualizuj = () => {
    const zbyva = Math.ceil((konec - Date.now()) / 1000);
    if (zbyva > 0) {
      const m = Math.floor(zbyva / 60);
      const s = String(zbyva % 60).padStart(2, '0');
      el.textContent = `⏱ Další měření až za ${m}:${s}`;
      el.className = 'odpocet odpocet-ceka';
    } else {
      el.textContent = `✓ Uplynulo ${minut} min – lze měřit`;
      el.className = 'odpocet odpocet-hotovo';
      clearInterval(odpocetCasovac);
    }
  };
  aktualizuj();
  odpocetCasovac = setInterval(aktualizuj, 1000);
  return el;
}

// Pole pro zadání čísla (velké písmo, číselná klávesnice).
function vykresliVstup(karta, krok) {
  const pole = prvek('input', 'vstup-cislo');
  pole.id = 'pole-vstup';
  pole.type = 'text';
  pole.inputMode = 'decimal';
  pole.autocomplete = 'off';
  pole.placeholder = '0,00';
  const ulozena = stav.hodnoty[krok.vstup.nazev];
  if (ulozena !== undefined) pole.value = formatCislo(ulozena);

  const popisek = prvek('label', 'vstup-popisek', krok.vstup.popisek || 'Hodnota');
  popisek.htmlFor = pole.id;
  const radek = prvek('div', 'vstup-radek');
  radek.append(pole, prvek('span', 'vstup-jednotka', krok.vstup.jednotka || ''));
  const chyba = prvek('div', 'vstup-chyba', 'Zadejte číslo, např. 0,45');
  chyba.hidden = true;
  pole.addEventListener('input', () => { chyba.hidden = true; });

  karta.append(popisek, radek, chyba);
  return pole;
}

// ---------- Akce ----------

function potvrdHodnotu(krok, setiny) {
  stav.hodnoty[krok.vstup.nazev] = setiny;
  // Volitelně uložit i pod druhým jménem (např. "posledni_zkouska")
  if (krok.vstup.take_jako) stav.hodnoty[krok.vstup.take_jako] = setiny;
  const volba = (formatCislo(setiny) + ' ' + (krok.vstup.jednotka || '')).trim();
  if (krok.pravidla) {
    const { dalsi, vysvetleni, nastavit } = vyhodnotPravidla(krok);
    dokonciKrok(volba, dalsi, vysvetleni, nastavit);
  } else {
    dokonciKrok(volba, krok.dalsi);
  }
}

// nastavit = příznaky z tlačítka větve (např. ["odber_krve"]), podle kterých se pak ukazují úkoly
function dokonciKrok(volba, dalsi, vysvetleni, nastavit) {
  const zaznam = { krok: stav.aktualni, volba, cas: Date.now() };
  if (nastavit?.length) {
    zaznam.priznaky = nastavit;
    stav.priznaky.push(...nastavit);
  }
  const krok = najdiScenar(stav.scenar).kroky[stav.aktualni];
  if (krok.ukoly) {
    const celkem = krok.ukoly.filter(u => !jeUkolSkryty(u)).length;
    zaznam.ukoly = `${celkem - zbyvaUkolu(krok)} z ${celkem}`;
  }
  if (vysvetleni?.length) zaznam.vysvetleni = vysvetleni;
  stav.historie.push(zaznam);
  const scenar = najdiScenar(stav.scenar);
  if (dalsi && scenar.kroky[dalsi]) {
    stav.aktualni = dalsi;
  } else {
    stav.hotovo = true;
  }
  ulozStav();
  vykresli();
}

function krokZpet() {
  const posledni = stav.historie.pop();
  if (!posledni) return;
  // Vrátit i příznaky, které tento krok nastavil
  for (const p of posledni.priznaky || []) {
    const i = stav.priznaky.indexOf(p);
    if (i >= 0) stav.priznaky.splice(i, 1);
  }
  stav.aktualni = posledni.krok;
  stav.hotovo = false;
  ulozStav();
  vykresli();
}

async function novaKontrola() {
  if (await potvrdit('Začít novou kontrolu? Rozpracovaný postup se vymaže.')) {
    stav = null;
    ulozStav();
    vykresli();
  }
}

tlacitkoDomu.addEventListener('click', () => {
  if (vyhledavac) { vyhledavac = false; vykresli(); }  // z vyhledávače zpět na úvod
  else novaKontrola();
});

// ---------- Upozornění na novou verzi ----------
// Aplikace si při spuštění zapamatuje číslo verze (ze souboru sw.js). Když se pak
// (po návratu do aplikace, po připojení k internetu nebo každých 30 minut) objeví
// na internetu jiné číslo, ukáže nahoře upozornění s postupem.

let nactenaVerze = null;

async function zjistiVerzi() {
  try {
    const text = await (await fetch('sw.js', { cache: 'no-store' })).text();
    return (text.match(/VERZE\s*=\s*'([^']+)'/) || [])[1] || null;
  } catch (e) {
    return null; // bez internetu – nic se neděje
  }
}

async function zkontrolujNovouVerzi() {
  if (!navigator.onLine) return;
  const verze = await zjistiVerzi();
  if (!verze) return;
  if (!nactenaVerze) { nactenaVerze = verze; return; }
  if (verze !== nactenaVerze) ukazNovouVerzi();
}

function ukazNovouVerzi() {
  if (document.getElementById('nova-verze')) return;
  const box = prvek('div', 'nova-verze');
  box.id = 'nova-verze';
  box.setAttribute('role', 'alert');
  const postup = prvek('ol');
  postup.append(
    prvek('li', '', 'Klepněte na „Aktualizovat“ (rozpracovaná kontrola zůstane uložená).'),
    prvek('li', '', 'Pokud se nic nezmění: aplikaci úplně zavřete – i z přehledu spuštěných aplikací.'),
    prvek('li', '', 'Otevřete ji znovu s připojením k internetu.'));
  box.append(prvek('strong', '', 'Je k dispozici nová verze aplikace'), postup);
  const radek = prvek('div', 'radek');
  radek.append(
    tlacitko('Aktualizovat', 'tlacitko-uspech', () => location.reload()),
    tlacitko('Později', 'tlacitko-vedlejsi', () => box.remove()));
  box.append(radek);
  document.querySelector('.lista').after(box);
}

zkontrolujNovouVerzi();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') zkontrolujNovouVerzi();
});
window.addEventListener('online', zkontrolujNovouVerzi);
setInterval(zkontrolujNovouVerzi, 30 * 60 * 1000);

// ---------- Spuštění ----------

async function start() {
  nastavMotiv(nactiZPameti(KLIC_MOTIV) || 'dark');

  try {
    const odpoved = await fetch('data.json');
    data = await odpoved.json();
  } catch (e) {
    obsah.replaceChildren(prvek('p', 'pozor',
      'Nepodařilo se načíst soubor data.json. Zkontrolujte, že v něm není chyba (např. chybějící nebo přebývající čárka).'));
    return;
  }

  // Obnovení rozpracované kontroly (pokud ještě odpovídá obsahu data.json)
  try {
    const ulozeny = JSON.parse(nactiZPameti(KLIC_STAV));
    const scenar = ulozeny && najdiScenar(ulozeny.scenar);
    if (scenar && scenar.kroky[ulozeny.aktualni] &&
        ulozeny.historie.every(h => scenar.kroky[h.krok])) {
      stav = ulozeny;
      stav.hodnoty = stav.hodnoty || {};
      stav.ukoly = stav.ukoly || {};
      stav.priznaky = stav.priznaky || [];
    }
  } catch (e) { stav = null; }

  vykresli();
}

if ('serviceWorker' in navigator) {
  // Kde service worker není povolen (např. náhled v aplikaci Claude), aplikace běží i bez offline režimu.
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

start();
