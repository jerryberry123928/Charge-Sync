import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import type { User } from '../../lib/types';
import { useToast } from '../../context/ToastContext';

/** Create (with first phone number) or edit a user. Operator only. */
export function UserModal({ open, user, onClose, onSaved }: { open: boolean; user: User | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ fname: '', lname: '', email: '', phone: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ fname: user?.fname ?? '', lname: user?.lname ?? '', email: user?.email ?? '', phone: '' });
      setError(null);
    }
  }, [open, user]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (user) {
        await api.users.update(user.user_id, { fname: form.fname, lname: form.lname, email: form.email });
        toast.success(`Saved changes to ${form.fname} ${form.lname}.`);
      } else {
        await api.users.create({ fname: form.fname, lname: form.lname, email: form.email, phone_numbers: form.phone ? [form.phone] : [] });
        toast.success(`${form.fname} ${form.lname} added.`);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={user ? 'Edit user' : 'Add a user'}
      description={user ? undefined : 'Adds a customer record. They can create a sign-in from the register page using this email.'}
      footer={
        <Button type="submit" form="user-form" loading={busy}>
          {user ? 'Save changes' : 'Add user'}
        </Button>
      }
    >
      <form id="user-form" className="form-grid" onSubmit={submit}>
        <TextField label="First name" value={form.fname} onChange={set('fname')} maxLength={60} required />
        <TextField label="Last name" value={form.lname} onChange={set('lname')} maxLength={60} required />
        <TextField label="Email" type="email" value={form.email} onChange={set('email')} required className="span-2" />
        {!user && <TextField label="Phone (optional)" type="tel" value={form.phone} onChange={set('phone')} placeholder="+91-9876543210" className="span-2" />}
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
