"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  addEmergencyContactAction,
  removeEmergencyContactAction,
  setPrimaryContactAction,
  updateEmergencyContactAction,
  type OnboardingActionState,
} from "@/app/(portal)/portal/onboarding/actions";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  FormField,
  Input,
} from "@/components/ui";
import { buildSafeTelHref } from "@/services/emergency-card.service";
import type { EmergencyContactRow } from "@/types/database";

interface EmergencyContactsManagerProps {
  initialContacts: EmergencyContactRow[];
  id?: string;
}

export function EmergencyContactsManager({
  initialContacts,
  id = "emergency-contacts",
}: EmergencyContactsManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [formOpen, setFormOpen] = useState(false);
  const [editingContact, setEditingContact] =
    useState<EmergencyContactRow | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [contactName, setContactName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [actionState, setActionState] = useState<OnboardingActionState>({
    status: "idle",
  });

  function openAddForm() {
    setEditingContact(null);
    setContactName("");
    setRelationship("");
    setPhoneNumber("");
    setIsPrimary(initialContacts.length === 0);
    setFieldErrors({});
    setActionState({ status: "idle" });
    setFormOpen(true);
  }

  function openEditForm(contact: EmergencyContactRow) {
    setEditingContact(contact);
    setContactName(contact.contact_name);
    setRelationship(contact.relationship);
    setPhoneNumber(contact.phone_number);
    setIsPrimary(!contact.is_secondary);
    setFieldErrors({});
    setActionState({ status: "idle" });
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingContact(null);
    setFieldErrors({});
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData();
    formData.set("contactName", contactName);
    formData.set("relationship", relationship);
    formData.set("phoneNumber", phoneNumber);
    if (isPrimary) {
      formData.set("isPrimary", "on");
    }

    startTransition(async () => {
      const result = editingContact
        ? await updateEmergencyContactAction(editingContact.id, formData)
        : await addEmergencyContactAction(formData);

      setActionState(result);
      setFieldErrors(result.fieldErrors ?? {});
      if (result.status === "success") {
        setFormOpen(false);
        setEditingContact(null);
        router.refresh();
      }
    });
  }

  function handleSetPrimary(contactId: string) {
    startTransition(async () => {
      const result = await setPrimaryContactAction(contactId);
      setActionState(result);
      if (result.status === "success") {
        router.refresh();
      }
    });
  }

  function handleDelete(contactId: string) {
    startTransition(async () => {
      const result = await removeEmergencyContactAction(contactId);
      setActionState(result);
      if (result.status === "success") {
        setConfirmDeleteId(null);
        if (editingContact?.id === contactId) {
          closeForm();
        }
        router.refresh();
      }
    });
  }

  return (
    <Card id={id}>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <CardTitle>Emergency Contacts</CardTitle>
          <CardDescription>
            Add, edit, prioritize, or remove people to contact in urgent care
            situations. Saved contacts automatically appear in your header
            Emergency Card.
          </CardDescription>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={openAddForm}
          className="shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Emergency Contact</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {actionState.status === "success" && actionState.message ? (
          <Alert variant="verified">{actionState.message}</Alert>
        ) : null}

        {actionState.status === "error" && actionState.message ? (
          <Alert variant="error" title="Could not update emergency contact">
            {actionState.message}
          </Alert>
        ) : null}

        {formOpen ? (
          <form
            onSubmit={handleSubmit}
            noValidate
            className="rounded-xl border border-blue-accent bg-light-blue p-4 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-primary">
                {editingContact
                  ? `Edit Contact: ${editingContact.contact_name}`
                  : "Add Emergency Contact"}
              </h3>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Close contact form"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary hover:bg-surface hover:text-primary cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                id="ec-contact-name"
                label="Contact Full Name"
                error={fieldErrors.contactName}
              >
                <Input
                  id="ec-contact-name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="e.g., Rohan Mehta"
                  maxLength={120}
                  hasError={Boolean(fieldErrors.contactName)}
                  required
                />
              </FormField>

              <FormField
                id="ec-relationship"
                label="Relationship"
                error={fieldErrors.relationship}
              >
                <Input
                  id="ec-relationship"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  placeholder="e.g., Spouse, Parent, Sibling"
                  maxLength={80}
                  hasError={Boolean(fieldErrors.relationship)}
                  required
                />
              </FormField>

              <FormField
                id="ec-phone-number"
                label="Phone Number"
                error={fieldErrors.phoneNumber}
              >
                <Input
                  id="ec-phone-number"
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="e.g., +91 98200 12345"
                  maxLength={30}
                  hasError={Boolean(fieldErrors.phoneNumber)}
                  required
                />
              </FormField>
            </div>

            <Checkbox
              id="ec-is-primary"
              label="Set as Primary Emergency Contact"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
            />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={closeForm}
                disabled={isPending}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={isPending}
                loadingText="Saving..."
              >
                {editingContact ? "Save Changes" : "Save Contact"}
              </Button>
            </div>
          </form>
        ) : null}

        {initialContacts.length > 0 ? (
          <ul className="space-y-3">
            {initialContacts.map((contact) => {
              const telHref = buildSafeTelHref(contact.phone_number);
              const isConfirmingDelete = confirmDeleteId === contact.id;

              return (
                <li
                  key={contact.id}
                  className="rounded-xl border border-blue-accent bg-light-blue p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[15px] font-semibold text-primary">
                          {contact.contact_name}
                        </p>
                        <Badge
                          variant={contact.is_secondary ? "neutral" : "priority"}
                        >
                          {contact.is_secondary ? "Secondary" : "Primary"}
                        </Badge>
                      </div>
                      <p className="text-[13px] text-secondary tabular-nums">
                        {contact.relationship} • {contact.phone_number}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {telHref ? (
                        <a
                          href={telHref}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-[13px] font-medium text-brand hover:bg-verified-bg hover:border-verified-border transition-colors"
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Call</span>
                        </a>
                      ) : null}

                      {contact.is_secondary ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleSetPrimary(contact.id)}
                        >
                          <Star className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Make Primary</span>
                        </Button>
                      ) : null}

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isPending}
                        onClick={() => openEditForm(contact)}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit</span>
                      </Button>

                      {!isConfirmingDelete ? (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={isPending}
                          onClick={() => setConfirmDeleteId(contact.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {isConfirmingDelete ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-error-border bg-error-bg px-3.5 py-2.5 text-[13px] text-error-text">
                      <span>
                        Remove <strong>{contact.contact_name}</strong> from your
                        emergency contacts?
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={isPending}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          loading={isPending}
                          loadingText="Removing..."
                          onClick={() => handleDelete(contact.id)}
                        >
                          Confirm Remove
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<PhoneCall className="h-5 w-5" aria-hidden="true" />}
            title="No emergency contacts saved yet"
            description="Add at least one trusted emergency contact here so their phone number is immediately available inside your Emergency Card."
          />
        )}
      </CardContent>
    </Card>
  );
}
