@IsTest
private class PageBackgroundControllerTest {
  // 1x1 transparent PNG
  private static final String PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  private static User makeUser(Boolean withAdminPermission) {
    Profile p = [SELECT Id FROM Profile WHERE Name = 'Standard User' LIMIT 1];
    String key = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
    User u = new User(
      Alias = 'pgbg' + key.left(4),
      Email = 'pgbg' + key + '@example.com',
      EmailEncodingKey = 'UTF-8',
      LastName = 'Background',
      LanguageLocaleKey = 'en_US',
      LocaleSidKey = 'en_US',
      ProfileId = p.Id,
      TimeZoneSidKey = 'America/New_York',
      Username = 'pgbg' + key + '@example.com.test'
    );
    insert u;
    PermissionSet ps = [
      SELECT Id
      FROM PermissionSet
      WHERE
        Name = :(withAdminPermission
          ? 'Page_Background_Admin'
          : 'Page_Background_Viewer')
    ];
    insert new PermissionSetAssignment(
      AssigneeId = u.Id,
      PermissionSetId = ps.Id
    );
    return u;
  }

  private static String json(Map<String, Object> m) {
    return System.JSON.serialize(m);
  }

  @IsTest
  static void getSettingsReturnsNullWhenNothingSaved() {
    System.runAs(makeUser(false)) {
      System.assertEquals(
        null,
        PageBackgroundController.getSettings('Account')
      );
    }
  }

  @IsTest
  static void adminSavesAndReadsColorSettings() {
    System.runAs(makeUser(true)) {
      Test.startTest();
      PageBackgroundController.Settings saved = PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{ 'effect' => 'Color', 'color' => '#1b5297' }
        )
      );
      Test.stopTest();
      System.assertEquals('Color', saved.effect);
      System.assertEquals('#1B5297', saved.color);
    }
    Page_Background_Setting__c row = Page_Background_Setting__c.getInstance(
      'Account'
    );
    System.assertNotEquals(null, row);
    System.assertEquals('#1B5297', row.Color__c);

    System.runAs(makeUser(false)) {
      PageBackgroundController.Settings read = PageBackgroundController.getSettings(
        'Account'
      );
      System.assertEquals('Color', read.effect);
      System.assertEquals('#1B5297', read.color);
    }
  }

  @IsTest
  static void saveUpdatesExistingRowAndKeepsOneRowPerObject() {
    System.runAs(makeUser(true)) {
      PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{ 'effect' => 'Color', 'color' => '#000000' }
        )
      );
      PageBackgroundController.Settings s = PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{
            'effect' => 'Matrix',
            'color' => '#000000',
            'matrixColor' => '#00ff41',
            'matrixSpeed' => 30,
            'matrixOpacity' => 80
          }
        )
      );
      System.assertEquals('Matrix', s.effect);
      System.assertEquals('#00FF41', s.matrixColor);
      System.assertEquals(30, s.matrixSpeed);
      System.assertEquals(80, s.matrixOpacity);
    }
    System.assertEquals(
      1,
      [SELECT COUNT() FROM Page_Background_Setting__c WHERE Name = 'Account']
    );
  }

  @IsTest
  static void saveClampsMatrixNumbersAndDropsInvalidColors() {
    System.runAs(makeUser(true)) {
      PageBackgroundController.Settings s = PageBackgroundController.saveSettings(
        'Contact',
        json(
          new Map<String, Object>{
            'effect' => 'Matrix',
            'color' => 'red',
            'matrixColor' => 'url(x)',
            'matrixSpeed' => 500,
            'matrixOpacity' => 1
          }
        )
      );
      System.assertEquals(null, s.color);
      System.assertEquals(null, s.matrixColor);
      System.assertEquals(60, s.matrixSpeed);
      System.assertEquals(10, s.matrixOpacity);
    }
  }

  @IsTest
  static void saveRejectsUnknownEffectAndUnsafeUrl() {
    System.runAs(makeUser(true)) {
      Boolean threw = false;
      try {
        PageBackgroundController.saveSettings(
          'Account',
          json(new Map<String, Object>{ 'effect' => 'Video' })
        );
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'unknown effect should be rejected');

      threw = false;
      try {
        PageBackgroundController.saveSettings(
          'Account',
          json(
            new Map<String, Object>{
              'effect' => 'Image',
              'imageUrl' => 'javascript:alert(1)'
            }
          )
        );
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'unsafe URL should be rejected');

      threw = false;
      try {
        PageBackgroundController.saveSettings(
          '',
          json(new Map<String, Object>{ 'effect' => 'Color' })
        );
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'blank object should be rejected');

      threw = false;
      try {
        PageBackgroundController.saveSettings('Account', '{not json');
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'bad JSON should be rejected');
    }
  }

  @IsTest
  static void imageUrlIsSavedAndReturned() {
    System.runAs(makeUser(true)) {
      PageBackgroundController.Settings s = PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{
            'effect' => 'Image',
            'imageUrl' => '/resource/Backgrounds/loop.gif'
          }
        )
      );
      System.assertEquals('/resource/Backgrounds/loop.gif', s.imageUrl);
      System.assertEquals('/resource/Backgrounds/loop.gif', s.resolvedImageUrl);
    }
  }

  @IsTest
  static void nonAdminCannotSaveOrUpload() {
    System.runAs(makeUser(false)) {
      Boolean threw = false;
      try {
        PageBackgroundController.saveSettings(
          'Account',
          json(new Map<String, Object>{ 'effect' => 'Color' })
        );
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'save without permission should fail');

      threw = false;
      try {
        PageBackgroundController.uploadImage('a.png', PNG_BASE64);
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'upload without permission should fail');
    }
    System.assertEquals(0, [SELECT COUNT() FROM Page_Background_Setting__c]);
  }

  @IsTest
  static void adminUploadsImageAndSavedSettingResolvesItsUrl() {
    System.runAs(makeUser(true)) {
      Test.startTest();
      PageBackgroundController.UploadResult r = PageBackgroundController.uploadImage(
        'loop.png',
        PNG_BASE64
      );
      Test.stopTest();
      System.assertNotEquals(null, r.versionId);
      System.assert(String.isNotBlank(r.url), 'upload returns a display URL');

      ContentVersion cv = [
        SELECT Title, FileExtension
        FROM ContentVersion
        WHERE Id = :r.versionId
      ];
      System.assertEquals('png', cv.FileExtension);

      PageBackgroundController.Settings s = PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{
            'effect' => 'Image',
            'imageVersionId' => r.versionId
          }
        )
      );
      System.assertEquals(r.versionId, s.imageVersionId);
      System.assertEquals(r.url, s.resolvedImageUrl);
    }
  }

  @IsTest
  static void uploadRejectsNonImagesEmptyAndOversizedFiles() {
    PageBackgroundController.maxBytes = 10;
    System.runAs(makeUser(true)) {
      List<List<String>> bad = new List<List<String>>{
        new List<String>{
          'notes.txt',
          EncodingUtil.base64Encode(Blob.valueOf('hello'))
        },
        new List<String>{ 'empty.png', '' },
        new List<String>{
          'big.gif',
          EncodingUtil.base64Encode(Blob.valueOf('x'.repeat(11)))
        }
      };
      for (List<String> b : bad) {
        Boolean threw = false;
        try {
          PageBackgroundController.uploadImage(b[0], b[1]);
        } catch (AuraHandledException e) {
          threw = true;
        }
        System.assert(threw, 'should reject ' + b[0]);
      }
    }
    System.assertEquals(
      0,
      [
        SELECT COUNT()
        FROM ContentVersion
        WHERE Title IN ('notes', 'empty', 'big')
      ]
    );
  }

  @IsTest
  static void unknownVersionIdFallsBackToServletUrl() {
    System.runAs(makeUser(true)) {
      PageBackgroundController.Settings s = PageBackgroundController.saveSettings(
        'Account',
        json(
          new Map<String, Object>{
            'effect' => 'Image',
            'imageVersionId' => '068000000000000AAA'
          }
        )
      );
      System.assertEquals(
        '/sfc/servlet.shepherd/version/download/068000000000000AAA',
        s.resolvedImageUrl
      );

      Boolean threw = false;
      try {
        PageBackgroundController.saveSettings(
          'Account',
          json(
            new Map<String, Object>{
              'effect' => 'Image',
              'imageVersionId' => '001000000000000'
            }
          )
        );
      } catch (AuraHandledException e) {
        threw = true;
      }
      System.assert(threw, 'non-ContentVersion id should be rejected');
    }
  }
}
