// Inputs: 44px high, black border, label above, error text below.
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

interface FieldProps {
  label: string;
  error?: string;
}

function Field({ id, label, error, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const described = (id: string, error?: string) => ({
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : undefined,
});

export function Select({ label, error, children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <select id={id} className="field-control" {...described(id, error)} {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function TextInput({ label, error, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <input id={id} className="field-control" {...described(id, error)} {...rest} />
    </Field>
  );
}

export function TextArea({ label, error, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <textarea id={id} className="field-control" {...described(id, error)} {...rest} />
    </Field>
  );
}

export function FileDrop({ label, error, accept, onFile }: FieldProps & { accept: string; onFile: (file: File) => void }) {
  const id = useId();
  return (
    <Field id={id} label={label} error={error}>
      <div
        className="field-control row"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        <input
          id={id}
          type="file"
          accept={accept}
          {...described(id, error)}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = '';
          }}
        />
        <span className="quiet small">or drop it here</span>
      </div>
    </Field>
  );
}
