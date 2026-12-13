import type { ReactNode } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

interface ModalDialogProps {
  className?: string;
  onClose: () => void;
  children: ReactNode;
}

/** O pai controla a montagem. O overlay cuida de foco, Escape e clique fora. */
export function ModalDialog({ className, onClose, children }: ModalDialogProps) {
  return (
    <ModalOverlay className="modal-backdrop" isOpen isDismissable onOpenChange={open => {
      if (!open) onClose();
    }}>
      <Modal>
        <Dialog className={className ? `modal-dialog ${className}` : 'modal-dialog'} aria-modal="true">
          {children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

export function ModalTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <Heading slot="title" level={2} className={className}>{children}</Heading>;
}
