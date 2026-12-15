import type { Answers, Question } from '@shared/types';

const OTHER = 'other';

/** Plain words, and the usual answers, for the settings this app knows. Any other setting is asked in the plugin's own words. */
const KNOWN: Record<string, { label: string; choices: (usual: string) => { value: string; label: string }[]; other: string; placeholder: string; hint(value: string, usual: string): string }> = {
  blocks_repo: {
    label: 'When the design needs a block WordPress lacks',
    choices: (usual) => [{ value: usual, label: `Use ${usual}` }, { value: 'none', label: 'Make a plugin for this site' }],
    other: 'Use another blocks repository…', placeholder: 'owner/name on GitHub',
    hint: (value, usual) => value === 'none' ? 'Each new block is a plugin of its own on the site. Nothing is reused from a shared repository.'
      : value === usual ? 'Blocks are reused from this public repository. A new one is built in a copy on the site, and nothing is pushed.'
        : 'It has to be laid out like the default one: one plugin a folder, with a release for each.',
  },
  forms_plugin: {
    label: 'Forms',
    choices: (usual) => [{ value: usual, label: usual === 'jetpack' ? 'Jetpack Forms' : usual }],
    other: 'Another plugin…', placeholder: 'contact-form-7',
    hint: (value) => value === 'jetpack' ? 'If the design comes with notes that name a forms plugin, the notes win.'
      : 'Only Jetpack forms are built for you. For any other plugin, each form is left as a marked placeholder to fill in.',
  },
};

export function Questions({ questions, answers, disabled, onAnswer }: { questions: Question[]; answers: Answers; disabled: boolean; onAnswer(key: string, value: string): void }) {
  return questions.map(({ key, title, description, usual }) => {
    const known = KNOWN[key];
    const value = answers[key] ?? usual;
    const id = `q-${key}`;
    if (!known) {
      return (
        <div className="row question" key={key}>
          <label htmlFor={id}>{title}</label>
          <input id={id} value={value} disabled={disabled} aria-describedby={description ? `${id}-hint` : undefined} onChange={(event) => onAnswer(key, event.target.value)} />
          {description && <p className="hint" id={`${id}-hint`}>{description}</p>}
        </div>
      );
    }
    const choices = known.choices(usual);
    const listed = choices.some((choice) => choice.value === value);
    return (
      <div className="row question" key={key}>
        <label htmlFor={id}>{known.label}</label>
        <div className="control">
          <select id={id} value={listed ? value : OTHER} disabled={disabled} aria-describedby={`${id}-hint`} onChange={(event) => onAnswer(key, event.target.value === OTHER ? '' : event.target.value)}>
            {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            <option value={OTHER}>{known.other}</option>
          </select>
          {!listed && <input id={`${id}-other`} aria-label={`${known.label}: ${known.placeholder}`} placeholder={known.placeholder} value={value} disabled={disabled} autoFocus={value === ''} spellCheck={false} onChange={(event) => onAnswer(key, event.target.value.trim())} />}
        </div>
        <p className="hint" id={`${id}-hint`}>{known.hint(value, usual)}</p>
      </div>
    );
  });
}
