import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

async function getEnglishDefinition(word, signal) {
  const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal });
  if (response.status === 404) throw new Error(`No English definition found for "${word}".`);
  if (!response.ok) throw new Error('The English dictionary service is unavailable.');

  const entries = await response.json();
  const meanings = entries.flatMap(entry => entry.meanings || []);
  const meaning = meanings.find(item => item.definitions?.some(definition => definition.definition));
  const definition = meaning?.definitions?.find(item => item.definition)?.definition;
  if (!definition) throw new Error(`No English definition found for "${word}".`);

  const phonetic = entries.find(entry => entry.phonetic)?.phonetic
    || entries.flatMap(entry => entry.phonetics || []).find(item => item.text)?.text
    || '';

  return { definition, partOfSpeech: meaning.partOfSpeech || '', phonetic };
}

async function getHindiTranslation(definition, signal) {
  const query = new URLSearchParams({ q: definition, langpair: 'en|hi' });
  const response = await fetch(`https://api.mymemory.translated.net/get?${query}`, { signal });
  if (!response.ok) throw new Error('The Hindi translation service is unavailable.');

  const data = await response.json();
  const translation = data.responseData?.translatedText;
  if (Number(data.responseStatus) !== 200 || typeof translation !== 'string' || !translation.trim()) {
    throw new Error('A Hindi translation is unavailable for this word.');
  }

  return translation;
}

async function lookupWord(word, signal) {
  const definition = await getEnglishDefinition(word, signal);
  let translation = '';
  let translationError = '';
  try {
    translation = await getHindiTranslation(definition.definition, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    translationError = error.message || 'Hindi translation is unavailable.';
  }

  return {
    word,
    ...definition,
    translation,
    translationError
  };
}

export default function DictionaryLookup({ word = '', searchable = false, onClose }) {
  const [query, setQuery] = useState(word);
  const [lookup, setLookup] = useState({ status: 'idle', result: null, error: '' });
  const controller = useRef(null);

  const runLookup = useCallback(async value => {
    const normalizedWord = value.trim();
    if (!/^[A-Za-z]+(?:['’][A-Za-z]+)*$/.test(normalizedWord)) {
      controller.current?.abort();
      setLookup({ status: 'error', result: null, error: 'Enter one English word to look up.' });
      return;
    }

    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    setLookup({ status: 'loading', result: null, error: '' });

    try {
      const result = await lookupWord(normalizedWord, nextController.signal);
      if (!nextController.signal.aborted) setLookup({ status: 'success', result, error: '' });
    } catch (error) {
      if (error.name !== 'AbortError' && !nextController.signal.aborted) {
        setLookup({ status: 'error', result: null, error: error.message || 'Dictionary lookup failed.' });
      }
    }
  }, []);

  useEffect(() => {
    if (!word) return undefined;
    const nextController = new AbortController();
    controller.current = nextController;
    lookupWord(word, nextController.signal)
      .then(result => {
        if (!nextController.signal.aborted) setLookup({ status: 'success', result, error: '' });
      })
      .catch(error => {
        if (error.name !== 'AbortError' && !nextController.signal.aborted) {
          setLookup({ status: 'error', result: null, error: error.message || 'Dictionary lookup failed.' });
        }
      });
    return () => nextController.abort();
  }, [word]);

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    if (!onClose) return undefined;
    const closeOnEscape = event => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <aside className={`dictionary-panel${onClose ? ' reader-dictionary' : ''}`} aria-label="Dictionary lookup">
      <div className="dictionary-header">
        <strong>Dictionary</strong>
        {onClose && <button className="dictionary-close" type="button" onClick={onClose} aria-label="Close dictionary"><X size={18} /></button>}
      </div>
      {searchable && (
        <div className="dictionary-search" role="search">
          <input
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                runLookup(query);
              }
            }}
            placeholder="Enter an English word"
            aria-label="Word to look up"
          />
          <button className="button button-primary" type="button" onClick={() => runLookup(query)} disabled={lookup.status === 'loading'}>Look up</button>
        </div>
      )}
      {lookup.status === 'idle' && searchable && <p className="dictionary-hint">Search a word to see its English definition and Hindi meaning.</p>}
      {(lookup.status === 'loading' || (word && lookup.status === 'idle')) && <p className="dictionary-hint" role="status">Looking up “{query}”...</p>}
      {lookup.status === 'error' && <p className="dictionary-error" role="alert">{lookup.error}</p>}
      {lookup.status === 'success' && (
        <div className="dictionary-result">
          <p className="dictionary-word-heading">{lookup.result.word || word}{lookup.result.phonetic && <span>{lookup.result.phonetic}</span>}</p>
          {lookup.result.partOfSpeech && <small>{lookup.result.partOfSpeech}</small>}
          <p><strong>English definition:</strong> {lookup.result.definition}</p>
          <p><strong>Hindi meaning:</strong> {lookup.result.translation || lookup.result.translationError}</p>
        </div>
      )}
      <small className="dictionary-disclosure">The searched word and its public definition go to dictionary services; your story text is not sent.</small>
    </aside>
  );
}
