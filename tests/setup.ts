import '@testing-library/jest-dom';

// jsdom has no layout, so it doesn't implement this.
Element.prototype.scrollIntoView = () => {};
