import { useState } from 'react';
import { ArrowRight, Building2, DoorClosed } from 'lucide-react';
import Button from '@/components/ui/Button.jsx';
import { cn } from '@/utils/cn.js';

/** A row of large tap targets backed by native radio buttons (keyboard and screen-reader friendly). */
function ChoiceGroup({ legend, name, options, value, onChange, error }) {
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="text-sm font-semibold text-slate-800">{legend}</legend>
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {options.map((option) => {
          const checked = value === option.value;
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition has-focus-visible:ring-4 has-focus-visible:ring-brand-500/20',
                checked ? 'border-brand-500 bg-brand-25 text-brand-800 ring-1 ring-brand-500' : 'border-slate-200 bg-white text-slate-700',
                option.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-brand-300',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                disabled={option.disabled}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span className="text-[15px] font-semibold">{option.label}</span>
              {option.hint && <span className="text-xs text-slate-500">{option.hint}</span>}
            </label>
          );
        })}
      </div>
      {error && (
        <p id={`${name}-error`} className="mt-1.5 text-sm text-red-600">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * After scanning the hostel's QR code: choose block (when there is more than
 * one), floor number, then room.
 */
export default function RoomPicker({ hostel, blocks, initial, eyebrow, title, description, submitLabel = 'Continue', onPick }) {
  const [blockCode, setBlockCode] = useState(initial?.blockCode ?? (blocks.length === 1 ? blocks[0].code : ''));
  const [floorNumber, setFloorNumber] = useState(initial ? String(initial.floorNumber) : '');
  const [roomNumber, setRoomNumber] = useState(initial?.roomNumber ?? '');
  const [errors, setErrors] = useState({});

  const block = blocks.find((candidate) => candidate.code === blockCode);
  const floor = block?.floors.find((candidate) => String(candidate.number) === floorNumber);

  const chooseBlock = (code) => {
    setBlockCode(code);
    setFloorNumber('');
    setRoomNumber('');
    setErrors({});
  };
  const chooseFloor = (number) => {
    setFloorNumber(number);
    setRoomNumber('');
    setErrors({});
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const found = {};
    if (!block) found.block = 'Choose your block';
    else if (!floor) found.floor = 'Choose your floor';
    else if (!roomNumber) found.room = 'Choose your room';
    setErrors(found);
    if (!Object.keys(found).length) onPick({ blockCode, floorNumber: floor.number, roomNumber });
  };

  const header = (
    <>
      {eyebrow && <p className="text-sm font-semibold text-brand-600">{eyebrow}</p>}
      <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px]">{title}</h1>
      {description && <p className="mt-2 text-[15px] text-slate-500">{description}</p>}
      <p className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-700">
        <Building2 className="size-4 text-brand-600" aria-hidden="true" />
        {hostel.name}
      </p>
    </>
  );

  if (!blocks.length) {
    return (
      <div>
        {header}
        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <DoorClosed className="mt-0.5 size-5 shrink-0 text-amber-600" aria-hidden="true" />
          No rooms are open for registration in this hostel yet. Please contact the hostel office.
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {header}
      <div className="mt-6 space-y-6">
        {blocks.length > 1 && (
          <ChoiceGroup
            legend="Block"
            name="block"
            value={blockCode}
            onChange={chooseBlock}
            error={errors.block}
            options={blocks.map((option) => ({ value: option.code, label: option.name }))}
          />
        )}
        {block && (
          <ChoiceGroup
            legend="Floor number"
            name="floor"
            value={floorNumber}
            onChange={chooseFloor}
            error={errors.floor}
            options={block.floors.map((option) => ({
              value: String(option.number),
              label: `Floor ${option.number}`,
              hint: option.label && option.label !== `Floor ${option.number}` ? option.label : undefined,
            }))}
          />
        )}
        {floor && (
          <ChoiceGroup
            legend="Room"
            name="room"
            value={roomNumber}
            onChange={(value) => {
              setRoomNumber(value);
              setErrors({});
            }}
            error={errors.room}
            options={floor.rooms.map((option) => ({
              value: option.roomNumber,
              label: option.roomNumber,
              hint: option.isFull ? 'Full' : undefined,
              disabled: option.isFull,
            }))}
          />
        )}
      </div>
      <Button type="submit" size="lg" fullWidth rightIcon={ArrowRight} className="mt-8">
        {submitLabel}
      </Button>
    </form>
  );
}
