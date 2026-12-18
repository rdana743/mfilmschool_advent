// GitHub Pages cannot serve the session API. Keep sessions on one origin.
if (location.hostname === 'rdana743.github.io') {
  location.replace('https://huma.marketing/mshk-advent/' + location.hash);
}
