import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import Input from './Input.jsx';

export default function PasswordInput({ showIcon = true, ...props }) {
  const [visible, setVisible] = useState(false);
  const ToggleIcon = visible ? EyeOff : Eye;

  return (
    <Input
      type={visible ? 'text' : 'password'}
      leftIcon={showIcon ? Lock : undefined}
      rightElement={
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2"
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          <ToggleIcon className="size-[18px]" />
        </button>
      }
      {...props}
    />
  );
}
