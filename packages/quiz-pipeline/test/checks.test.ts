import { describe, expect, it } from 'vitest';
import { checkClue, isGoodStyleExample, stemOf } from '../src/checks';
import { parseCsv } from '../src/csv';
import { cleanGloss, isValidLemma } from '../src/lexicon';
import { judgeSolver, matchesPattern, passes, solverPattern } from '../src/verify';

describe('checkClue', () => {
  it('accetta una definizione pulita', () => {
    expect(checkClue('Lo si apre quando piove', 'ombrello')).toEqual([]);
  });
  it('rifiuta la risposta nella definizione, anche con accenti', () => {
    expect(checkClue('La libertà di parola', 'libertà')).toContain('contiene la risposta');
  });
  it('rifiuta parole della stessa famiglia', () => {
    expect(checkClue('Lo è chi è libero', 'libertà')).toContain('contiene una parola della stessa famiglia');
  });
  it('rifiuta gli indizi sulle lettere', () => {
    expect(checkClue('In mezzo ai badili', 'dil')).toContain('gioca sulle lettere');
    expect(checkClue('Le iniziali del poeta', 'dante')).toContain('gioca sulle lettere');
  });
  it('rifiuta definizioni troppo lunghe o con puntini', () => {
    expect(checkClue('Si dice di chi... aspetta', 'paziente')).toContain('puntini di sospensione');
    expect(checkClue('a '.repeat(20), 'casa')).toContain('troppe parole');
  });
  it('radice', () => {
    expect(stemOf('cane')).toBe('cane');
    expect(stemOf('correre')).toBe('corre');
  });
  it('esempi di stile', () => {
    expect(isGoodStyleExample('Il cocomero settentrionale', 'anguria')).toBe(true);
    expect(isGoodStyleExample('Le iniziali di Dante', 'da')).toBe(false);
  });
});

describe('lessico', () => {
  it('lemmi validi', () => {
    expect(isValidLemma('libertà')).toBe(true);
    expect(isValidLemma('Roma')).toBe(false);
    expect(isValidLemma('re')).toBe(false);
    expect(isValidLemma('porta-finestra')).toBe(false);
  });
  it('pulisce le glosse', () => {
    expect(cleanGloss('Canis lupus ( tassonomia) ,  ecc')).toBe('Canis lupus, ecc');
  });
  it('csv con virgolette', () => {
    expect(parseCsv('a,b\n1,"x, ""y"""\n')).toEqual([['a', 'b'], ['1', 'x, "y"']]);
  });
});

describe('verifica', () => {
  it('passa se la risposta è unica', () => {
    const v = judgeSolver('cane', 'c _ _ e', { id: '1', answers: [{ word: 'cane', fit: 'piena' }, { word: 'cure', fit: 'parziale' }] }, []);
    expect(v.solvedFirst).toBe(true);
    expect(passes(v)).toBe(true);
  });
  it('ignora le risposte che non rispettano lo schema', () => {
    const v = judgeSolver('viso', 'v _ _ o', { id: '1', answers: [{ word: 'muso', fit: 'piena' }, { word: 'volto', fit: 'piena' }, { word: 'viso', fit: 'piena' }] }, []);
    expect(v.otherFullAnswers).toEqual([]);
    expect(v.solvedFirst).toBe(true);
  });
  it('non passa se c\'è un\'altra risposta piena compatibile', () => {
    const w = judgeSolver('viso', 'v _ _ o', { id: '1', answers: [{ word: 'vaso', fit: 'piena' }, { word: 'viso', fit: 'piena' }] }, []);
    expect(w.otherFullAnswers).toEqual(['vaso']);
    expect(passes(w)).toBe(false);
  });
  it('non passa se il risolutore non la trova', () => {
    expect(passes(judgeSolver('cane', 'c _ _ e', { id: '1', answers: [{ word: 'cure', fit: 'piena' }] }, []))).toBe(false);
  });
  it('schema: prima lettera visibile, ultima mai, circa il 30% delle interne', () => {
    const p = solverPattern('ombrello', 3);
    expect(p.split(' ')).toHaveLength(8);
    expect(p.startsWith('o')).toBe(true);
    expect(p.endsWith('_')).toBe(true);
    expect(p.split(' ').filter((c) => c !== '_')).toHaveLength(3);
    expect(matchesPattern('ombrello', p)).toBe(true);
  });
});
