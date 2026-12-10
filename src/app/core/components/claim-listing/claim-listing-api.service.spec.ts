import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../services/auth.service';
import { ClaimListingApiService, ClaimListingTarget } from './claim-listing-api.service';

describe('ClaimListingApiService', () => {
  let api: ClaimListingApiService;
  let requests: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => 'fixture-token' } },
      ],
    });
    api = TestBed.inject(ClaimListingApiService);
    requests = TestBed.inject(HttpTestingController);
  });

  afterEach(() => requests.verify());

  const modules: { kind: ClaimListingTarget['kind']; path: string; identityField?: string; photoField: string }[] = [
    { kind: 'TUTOR', path: 'tutor-claim', photoField: 'photo' },
    { kind: 'EDUHUB', path: 'edu-item-claim', identityField: 'organizerName', photoField: 'photo' },
    { kind: 'PG_HOSTEL', path: 'pg-hostel-claim', identityField: 'ownerName', photoField: 'photos' },
  ];

  for (const { kind, path, identityField, photoField } of modules) {
    const target = { kind, id: 5 };
    const base = `${environment.apiUrl}/${path}/5`;

    it(`uses the authenticated ${kind} channel verification routes`, () => {
      const channel = 'EMAIL';
      api.startVerification(target, channel).subscribe();
      const start = requests.expectOne({ method: 'POST', url: base + '/otp/start?channel=EMAIL' });
      expect(start.request.headers.get('Authorization')).toBe('Bearer fixture-token');
      expect(start.request.params.get('channel')).toBe(channel);
      start.flush({ success: true });

      api.verifyCode(target, channel, '012345').subscribe();
      const verify = requests.expectOne({ method: 'POST', url: base + '/otp/verify?channel=' + channel });
      expect(verify.request.headers.get('Authorization')).toBe('Bearer fixture-token');
      expect(verify.request.params.get('channel')).toBe(channel);
      expect(verify.request.body.get('otp')).toBe('012345');
      expect(verify.request.body.get('channel')).toBe(channel);
      verify.flush({ success: true });
    });

    it(`submits the ${kind} document to the matching module with authorization`, () => {
      const fixture = new File(['test'], 'fixture.pdf', { type: 'application/pdf' });
      api.document(target, fixture, 'Passport', {
        name: 'Fixture', email: 'fixture@example.com', phone: '+910000000000',
      }).subscribe();
      const request = requests.expectOne({ method: 'POST', url: base + '/document' });
      expect(request.request.headers.get('Authorization')).toBe('Bearer fixture-token');
      const body = request.request.body as FormData;
      expect(body.get('document')).toEqual(fixture);
      expect(body.get('documentType')).toBe('Passport');
      const fields: string[] = [];
      body.forEach((_value, field) => fields.push(field));
      expect(fields).toEqual(identityField ? [
        'document', 'documentType', identityField, identityField.replace('Name', 'Phone'), identityField.replace('Name', 'Email'),
      ] : ['document', 'documentType']);
      request.flush({ success: true });
    });

    it(`uses the correct multipart photo field for ${kind}`, () => {
      api.updatePhoto(target, new Blob(['test'], { type: 'image/jpeg' }), 'Fixture photo').subscribe();
      const request = requests.expectOne({ method: 'PUT', url: base + '/photo' });
      const body = request.request.body as FormData;
      expect(body.has(photoField)).toBeTrue();
      expect(body.has('headline')).toBe(kind === 'TUTOR');
      request.flush({ success: true });
    });
  }

  it('only sends fields explicitly supplied in a profile update', () => {
    api.updateProfile({ kind: 'EDUHUB', id: 5 }, { city: 'Mumbai' }).subscribe();
    const request = requests.expectOne({ method: 'PUT', url: environment.apiUrl + '/edu-item-claim/5/complete-profile' });
    const fields: [string, FormDataEntryValue][] = [];
    (request.request.body as FormData).forEach((value, field) => fields.push([field, value]));
    expect(fields).toEqual([['city', 'Mumbai']]);
    request.flush({ success: true });
  });

  it('sends the removal reason as a form body', () => {
    api.remove({ kind: 'TUTOR', id: 5 }, 'Fixture', 'Review requested').subscribe();
    const request = requests.expectOne({ method: 'POST', url: environment.apiUrl + '/tutor-claim/5/request-removal' });
    expect(request.request.serializeBody()).toBe('reason=Fixture&note=Review%20requested');
    request.flush({ success: true });
  });
});
