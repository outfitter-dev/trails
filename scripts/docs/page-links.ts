import {
  decodeMarkdownDestination,
  markdownEvents,
} from '../adr-markdown-parser.ts';

export interface PageLink {
  /** Whether the link sits in a list under a `## Pages` heading. */
  readonly inPagesList: boolean;
  /** One-based line where the reader sees the link. */
  readonly line: number;
  readonly target: string;
}

type MarkdownEvents = ReturnType<typeof markdownEvents>;
type Token = MarkdownEvents[number][1];

interface OpenLink {
  readonly inPagesList: boolean;
  readonly line: number;
  /** The label a reference-style link looks up, or its own text. */
  label: string;
  target: string | undefined;
}

/** Labels match without regard to case or repeated space, as in CommonMark. */
const normalizeLabel = (label: string): string =>
  label.trim().replaceAll(/\s+/gu, ' ').toLowerCase().toUpperCase();

const collectDefinitions = (
  events: MarkdownEvents,
  textOf: (token: Token) => string
): ReadonlyMap<string, string> => {
  const definitions = new Map<string, string>();
  let label = '';
  for (const [phase, token] of events) {
    if (phase === 'exit') {
      continue;
    }
    if (token.type === 'definitionLabelString') {
      label = normalizeLabel(textOf(token));
    } else if (
      token.type === 'definitionDestinationString' &&
      // The first definition of a label wins.
      !definitions.has(label)
    ) {
      definitions.set(label, textOf(token));
    }
  }
  return definitions;
};

/**
 * Find every link where it is rendered. A reference-style link counts at the
 * place that uses it, not where its destination is defined.
 */
export const findPageLinks = (markdown: string): readonly PageLink[] => {
  // The parser drops an initial BOM before it counts offsets.
  const source = markdown.replace(/^\uFEFF/u, '');
  const textOf = (token: Token): string =>
    source.slice(token.start.offset, token.end.offset);

  const events = markdownEvents(markdown);
  const definitions = collectDefinitions(events, textOf);
  const links: OpenLink[] = [];
  // Images nest inside links and links inside image text, so both are tracked.
  const open: OpenLink[] = [];
  let headingLevel = 0;
  let headingText = '';
  let inPages = false;
  let listDepth = 0;

  const enter = (token: Token): void => {
    switch (token.type) {
      case 'listOrdered':
      case 'listUnordered': {
        listDepth += 1;
        break;
      }
      case 'atxHeading':
      case 'setextHeading': {
        headingLevel = 0;
        headingText = '';
        break;
      }
      case 'atxHeadingSequence': {
        // A closing sequence repeats the token, so the first one decides.
        headingLevel ||= textOf(token).length;
        break;
      }
      case 'setextHeadingLineSequence': {
        headingLevel = textOf(token).startsWith('=') ? 1 : 2;
        break;
      }
      case 'atxHeadingText':
      case 'setextHeadingText': {
        headingText = textOf(token).trim();
        break;
      }
      case 'link':
      case 'image': {
        open.push({
          inPagesList: inPages && listDepth > 0,
          label: '',
          line: token.start.line,
          target: undefined,
        });
        break;
      }
      default: {
        break;
      }
    }
  };

  const exit = (token: Token): void => {
    const current = open.at(-1);
    switch (token.type) {
      case 'listOrdered':
      case 'listUnordered': {
        listDepth -= 1;
        break;
      }
      case 'atxHeading':
      case 'setextHeading': {
        // A heading inside a list item does not start or end the section.
        if (listDepth === 0 && headingLevel <= 2) {
          inPages = headingLevel === 2 && headingText === 'Pages';
        }
        break;
      }
      case 'labelText':
      case 'referenceString': {
        if (current) {
          current.label = textOf(token);
        }
        break;
      }
      case 'resource': {
        if (current) {
          // A link with an empty destination has no destination token.
          current.target ??= '';
        }
        break;
      }
      case 'resourceDestinationString': {
        if (current) {
          current.target = textOf(token);
        }
        break;
      }
      case 'link': {
        const link = open.pop();
        if (link) {
          links.push(link);
        }
        break;
      }
      case 'image': {
        open.pop();
        break;
      }
      default: {
        break;
      }
    }
  };

  for (const [phase, token] of events) {
    if (phase === 'enter') {
      enter(token);
    } else {
      exit(token);
    }
  }

  return links.flatMap(({ inPagesList, label, line, target }) => {
    const destination = target ?? definitions.get(normalizeLabel(label));
    return destination === undefined
      ? []
      : [
          {
            inPagesList,
            line,
            target: decodeMarkdownDestination(destination),
          },
        ];
  });
};
