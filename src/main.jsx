import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// Without this, one bad value anywhere would leave a blank page.
class Safety extends Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    return this.state.broken
      ? <div className="center"><div className="empty"><p>Something went wrong on this screen. Your saved data is fine.</p><button className="btn red" onClick={() => { location.hash = 'home'; location.reload(); }}>Reload the app</button></div></div>
      : this.props.children;
  }
}

createRoot(document.getElementById('root')).render(<Safety><App /></Safety>);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {}); // only the offline copy depends on it
