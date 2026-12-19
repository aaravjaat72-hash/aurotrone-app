export const PRESENTATION_CHANGED_EVENT = "aurotrone:presentation-changed";

export type PresentationBinding = {
  owner: EventTarget;
  isPresented: () => boolean;
  preview?: () => boolean;
};

export type PresentationValue = boolean | PresentationBinding;
