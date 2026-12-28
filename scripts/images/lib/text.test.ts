import { describe, expect, it } from 'vitest';
import { fileTitle } from './commons';
import { cleanAuthor, cleanDate, fold, mentions, normaliseTitle, stripHtml } from './text';

describe('stripHtml', () => {
  it('removes tags, decodes entities and collapses whitespace', () => {
    expect(stripHtml('<a href="//commons.wikimedia.org/wiki/User:X" title="User:X">Jean&nbsp;D.</a>\n  &amp; <b>co</b>')).toBe('Jean D. & co');
    expect(stripHtml('March&#233; &#x2013; Dakar')).toBe('Marché – Dakar');
    expect(stripHtml(undefined)).toBe('');
  });
  it('drops hidden blocks and scripts', () => {
    expect(stripHtml('<span style="display: none;">hidden</span>Visible<style>p{}</style>')).toBe('Visible');
  });
});

describe('cleanAuthor', () => {
  it('keeps a plain credit', () => {
    expect(cleanAuthor('<a href="https://www.flickr.com/people/1@N00">Ana Lima</a> from Recife, Brazil')).toBe('Ana Lima from Recife, Brazil');
  });
  it('recovers the name from the "no machine-readable author" boilerplate', () => {
    expect(cleanAuthor('No machine-readable author provided. <a>Gene.arboit</a> assumed (based on copyright claims).')).toBe('Gene.arboit');
  });
  it('caps very long credits', () => {
    expect(cleanAuthor('x'.repeat(300)).length).toBeLessThanOrEqual(120);
  });
});

describe('cleanDate', () => {
  it('finds the day or the year', () => {
    expect(cleanDate('2024-05-11 13:02:11')).toBe('2024-05-11');
    expect(cleanDate('Taken on 4 May 2019')).toBe('2019');
    expect(cleanDate('<time>circa 1920</time>')).toBe('1920');
    expect(cleanDate('unknown')).toBe('');
  });
});

describe('mentions', () => {
  it('ignores case and accents and matches whole words only', () => {
    expect(mentions('Markets in Montreal', 'Montréal')).toBe(true);
    expect(mentions("Marché Kermel (Dakar)", 'dakar')).toBe(true);
    expect(mentions('Parisian cafés', 'Paris')).toBe(false);
    expect(mentions('Côte-d’Ivoire', "Côte d'Ivoire")).toBe(true);
  });
  it('never matches very short terms', () => {
    expect(mentions('Rue de Sé', 'Sé')).toBe(false);
  });
  it('folds punctuation', () => {
    expect(fold('  São-Tomé & Príncipe ')).toBe('sao tome principe');
  });
});

describe('normaliseTitle', () => {
  it('accepts titles, underscores, URLs and missing prefixes', () => {
    expect(normaliseTitle('File:Marché_Jean-Talon.jpg')).toBe('File:Marché Jean-Talon.jpg');
    expect(normaliseTitle('https://commons.wikimedia.org/wiki/File:March%C3%A9_Jean-Talon.jpg')).toBe('File:Marché Jean-Talon.jpg');
    expect(normaliseTitle('image:dakar.jpg')).toBe('File:Dakar.jpg');
    expect(normaliseTitle('100% Dakar.jpg')).toBe('File:100% Dakar.jpg');
  });
});

describe('fileTitle', () => {
  it('replaces a wiki\'s own word for the file namespace', () => {
    expect(fileTitle('Fichier:Marché Jean-Talon.jpg')).toBe('File:Marché Jean-Talon.jpg');
    expect(fileTitle('Ficheiro:Pelourinho.jpg')).toBe('File:Pelourinho.jpg');
    expect(fileTitle('File:Paris: view.jpg')).toBe('File:Paris: view.jpg');
  });
});
