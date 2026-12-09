// The page frame. root is the folder the site is served from: "/" from market/local.mjs,
// "/<repo>/" on GitHub Pages. isStatic marks the Pages copy, whose /api/ answers are JSON files.
export function page(root="/",isStatic=false){
  return '<!doctype html><html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0c1118"><meta name="description" content="18 хөрөнгийн ханш, SPY-ийн магадлал, зах зээлийн сургалтын туслах.">'
    +'<meta name="talbar-root" content="'+root+'">'+(isStatic?'<meta name="talbar-static" content="1">':'')
    +'<title>Талбар · Зах зээл</title><link rel="icon" href="'+root+'desk/favicon.svg"><link rel="stylesheet" href="'+root+'desk/desk.css"></head><body><div id="desk"><p class="boot">Талбар · Ханшийг нээж байна…</p></div><script type="module" src="'+root+'desk/main.js"></script></body></html>';
}
export const shell=page();
