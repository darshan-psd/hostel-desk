import FormField from '@/components/ui/FormField.jsx';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import Textarea from '@/components/ui/Textarea.jsx';
import EntityFormModal from './EntityFormModal.jsx';

const TYPES = [
  { value: 'boys', label: 'Boys' },
  { value: 'girls', label: 'Girls' },
  { value: 'co_ed', label: 'Co-ed' },
];

export default function HostelFormModal({ hostel, onClose, onSubmit }) {
  return (
    <EntityFormModal
      open
      size="lg"
      onClose={onClose}
      title={hostel ? `Edit ${hostel.name}` : 'Add hostel'}
      submitLabel={hostel ? 'Save changes' : 'Create hostel'}
      initialValues={{
        name: hostel?.name ?? '',
        code: hostel?.code ?? '',
        hostelType: hostel?.hostelType ?? '',
        address: hostel?.address ?? '',
        wardenName: hostel?.wardenName ?? '',
        wardenPhone: hostel?.wardenPhone ?? '',
        description: hostel?.description ?? '',
      }}
      validate={(values) => {
        const errors = {};
        if (values.name.trim().length < 2) errors.name = 'Enter the hostel name';
        if (!/^[A-Za-z0-9-]{1,20}$/.test(values.code.trim())) errors.code = 'Up to 20 letters, numbers or dashes';
        if (!values.hostelType) errors.hostelType = 'Choose the hostel type';
        return errors;
      }}
      onSubmit={(values) =>
        onSubmit({
          name: values.name.trim(),
          code: values.code.trim(),
          hostelType: values.hostelType,
          address: values.address.trim() || null,
          wardenName: values.wardenName.trim() || null,
          wardenPhone: values.wardenPhone.trim() || null,
          description: values.description.trim() || null,
        })
      }
    >
      {({ values, set, errors }) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Hostel name" htmlFor="hostel-name" error={errors.name} required className="sm:col-span-2">
            <Input id="hostel-name" value={values.name} onChange={set('name')} error={errors.name} autoFocus />
          </FormField>
          <FormField label="Short code" htmlFor="hostel-code" error={errors.code} required hint="Shown on tickets and labels, e.g. ABH">
            <Input id="hostel-code" className="uppercase" value={values.code} onChange={set('code')} error={errors.code} />
          </FormField>
          <FormField label="Type" htmlFor="hostel-type" error={errors.hostelType} required>
            <Select id="hostel-type" placeholder="Select type" options={TYPES} value={values.hostelType} onChange={set('hostelType')} error={errors.hostelType} />
          </FormField>
          <FormField label="Warden name" htmlFor="hostel-warden">
            <Input id="hostel-warden" value={values.wardenName} onChange={set('wardenName')} />
          </FormField>
          <FormField label="Warden phone" htmlFor="hostel-phone" error={errors.wardenPhone}>
            <Input id="hostel-phone" type="tel" value={values.wardenPhone} onChange={set('wardenPhone')} error={errors.wardenPhone} />
          </FormField>
          <FormField label="Address" htmlFor="hostel-address" className="sm:col-span-2">
            <Input id="hostel-address" value={values.address} onChange={set('address')} />
          </FormField>
          <FormField label="Description" htmlFor="hostel-description" className="sm:col-span-2">
            <Textarea id="hostel-description" rows={2} maxLength={500} value={values.description} onChange={set('description')} />
          </FormField>
        </div>
      )}
    </EntityFormModal>
  );
}
