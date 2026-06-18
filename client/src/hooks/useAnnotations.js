import { useState, useCallback, useRef, useEffect } from 'react';
import { UNDO_DEPTH } from '../constants';

export default function useAnnotations(initialAnnotations = []) {
  const [past, setPast] = useState([]);
  const [present, setPresent] = useState(initialAnnotations);
  const [future, setFuture] = useState([]);
  const presentRef = useRef(present);

  useEffect(() => {
    presentRef.current = present;
  }, [present]);

  const pushState = useCallback((nextPresent) => {
    setPast(prev => {
      const next = [...prev, presentRef.current];
      if (next.length > UNDO_DEPTH) next.shift();
      return next;
    });
    setPresent(nextPresent);
    setFuture([]);
  }, []);

  const add = useCallback((annotation) => {
    pushState([...presentRef.current, annotation]);
  }, [pushState]);

  const remove = useCallback((id) => {
    pushState(presentRef.current.filter(a => a.id !== id));
  }, [pushState]);

  const update = useCallback((id, fields) => {
    pushState(presentRef.current.map(a => a.id === id ? { ...a, ...fields } : a));
  }, [pushState]);

  const undo = useCallback(() => {
    setPast(prev => {
      if (prev.length === 0) return prev;
      const prevState = prev[prev.length - 1];
      setFuture(f => [presentRef.current, ...f]);
      setPresent(prevState);
      return prev.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture(prev => {
      if (prev.length === 0) return prev;
      const nextState = prev[0];
      setPast(p => {
        const next = [...p, presentRef.current];
        if (next.length > UNDO_DEPTH) next.shift();
        return next;
      });
      setPresent(nextState);
      return prev.slice(1);
    });
  }, []);

  const setAll = useCallback((annotations) => {
    setPresent(annotations);
    setPast([]);
    setFuture([]);
  }, []);

  const clear = useCallback(() => {
    if (presentRef.current.length === 0) return;
    pushState([]);
  }, [pushState]);

  return {
    annotations: present,
    add,
    remove,
    update,
    undo,
    redo,
    setAll,
    clear,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };
}
