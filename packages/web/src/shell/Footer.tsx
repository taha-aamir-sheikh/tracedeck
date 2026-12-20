export const Footer = ({ openHelp }: { readonly openHelp: () => void }) => (
  <footer className="footer">
    <span className="hints">
      <span>
        <kbd>/</kbd> search
      </span>
      <span>
        <kbd>g</kbd> <kbd>o</kbd> overview
      </span>
      <span>
        <kbd>g</kbd> <kbd>s</kbd> sessions
      </span>
      <span>
        <kbd>h</kbd> hide names
      </span>
    </span>
    <button type="button" className="quiet" onClick={openHelp}>
      <kbd>?</kbd> shortcuts
    </button>
    <span className="version">TraceDeck {import.meta.env.VERSION}</span>
  </footer>
);
