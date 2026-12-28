import type { DocumentAttachment } from '~/types';

// Tiny made-up files for the demo binder, so the attachment preview and Export Attached Files
// can be tried without adding any. Both say EXAMPLE on them.

export const DEMO_POLICY_PDF: DocumentAttachment = {
  filename: 'EXAMPLE insurance summary.pdf',
  mimeType: 'application/pdf',
  size: 916,
  data:
    'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC' +
    '9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAg' +
    'MCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYm' +
    'oKPDwgL0xlbmd0aCAzNzIgPj4Kc3RyZWFtCkJUCi9GMSAyNCBUZgoxIDAgMCAxIDcyIDcwMCBUbQooRVhBTVBMRSAtIEluc3VyYW5jZSBQb2xp' +
    'Y3kgU3VtbWFyeSkgVGoKL0YxIDEyIFRmCjEgMCAwIDEgNzIgNjYwIFRtCihUaGlzIGlzIGEgbWFkZS11cCBzYW1wbGUgZmlsZS4gSXQgaXMgbm' +
    '90IGEgcmVhbCBwb2xpY3kuKSBUagovRjEgMTIgVGYKMSAwIDAgMSA3MiA2MzAgVG0KKExpZmU6IFN0YXRlIEZhcm0sIHBvbGljeSBMSUZFLTEy' +
    'MzQ1NikgVGoKL0YxIDEyIFRmCjEgMCAwIDEgNzIgNjEyIFRtCihIb21lOiBBbGxzdGF0ZSwgcG9saWN5IEhPTUUtNzg5MDEyKSBUagovRjEgMT' +
    'IgVGYKMSAwIDAgMSA3MiA1OTQgVG0KKEF1dG86IFByb2dyZXNzaXZlLCBwb2xpY3kgQVVUTy0zNDU2NzgpIFRqCkVUCmVuZHN0cmVhbQplbmRv' +
    'YmoKNSAwIG9iago8PCAvVHlwZSAvRm9udCAvU3VidHlwZSAvVHlwZTEgL0Jhc2VGb250IC9IZWx2ZXRpY2EgPj4KZW5kb2JqCnhyZWYKMCA2Cj' +
    'AwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAw' +
    'MDAwMDI0MSAwMDAwMCBuIAowMDAwMDAwNjYzIDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNz' +
    'MzCiUlRU9GCg==',
};

export const DEMO_CERTIFICATE_IMAGE: DocumentAttachment = {
  filename: 'EXAMPLE birth certificate scan.png',
  mimeType: 'image/png',
  size: 482,
  data:
    'iVBORw0KGgoAAAANSUhEUgAAAeAAAADwAQAAAADwDooXAAABqUlEQVR42u3bS2rDMBAG4CleeKkLGHSNLgK6UnKBOrmZIQtfI9AL2LsuBNPRyz' +
    'iOafOAIrm/nRhpNJ/Bjh5OIMQvbARcDqant3KxevZ2DcDAwMDAwMBZ48Et9mqQqrylojiUXTyUUw5w0Vil46AS868pknKAy8chL4GwA28Kx3Hu' +
    'k+PE4PfFZKCAy8YrnWTZPR7qYcAZ4yUD3hyePcSt4NB6zxMgcNYYX0SBgYGBgbeKLVXcVXK0RDtjjbR0vuwjpotH7qoUJ1M8Nte7j+xMjPMUcs' +
    'GUsUXMdgWz3Q6WTiKheKSIXQ+p4jlCkwuSCdXisYk9gBc3bDfdt1/vdqHYnHk5MM5898AoDYcJcDYw4kQXaq6J4+wXMlZmz9IwFndgYGBg4D/C' +
    'tu0vqqOW+egXpoH00Wj/06FELqq3B26o1qPPyQerXo+s/VmYXaoUHB65kcLY2/1703LlczLChx+xi/SCm0Nm+KOOmOrwUUlhicnoU2a4vbpmKd' +
    '9csxRYj1njz/Gmh+WKL2rWw/Ykht6m8fwlQ8KP57wwVgxgYGDgh/B//K/RCxtwMfgbZYNv5MujCfwAAAAASUVORK5CYII=',
};
