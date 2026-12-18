/**
 * Server side of the recordPageBackground LWC.
 *
 * Settings are kept in the Page_Background_Setting__c list custom setting (one row per
 * object, Name = object API name). Custom settings use their own storage limit, so saving
 * works in orgs whose data storage is full. Uploaded images are stored as Files
 * (ContentVersion, file storage) and shared through a ContentDistribution link so every
 * user who sees the page can load the image.
 *
 * Runs without sharing on purpose: the custom setting and the distribution link must be
 * readable by every user of the page. Writes are gated by the Page_Background_Admin
 * custom permission.
 */
public without sharing class PageBackgroundController {
  public static final String ADMIN_PERMISSION = 'Page_Background_Admin';
  public static final String SERVLET_PREFIX = '/sfc/servlet.shepherd/version/download/';

  @TestVisible
  static Integer maxBytes = 2 * 1024 * 1024;

  private static final Set<String> EFFECTS = new Set<String>{
    'Color',
    'Image',
    'Matrix'
  };
  private static final Set<String> IMAGE_EXTENSIONS = new Set<String>{
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp'
  };
  private static final Pattern HEX = Pattern.compile('^#[0-9a-fA-F]{6}$');
  private static final Pattern SAFE_URL = Pattern.compile(
    '^(https://[^\\s"\'()<>\\\\]+|/[^/\\s"\'()<>\\\\][^\\s"\'()<>\\\\]*)$'
  );

  public class Settings {
    @AuraEnabled
    public String effect;
    @AuraEnabled
    public String color;
    @AuraEnabled
    public String imageUrl;
    @AuraEnabled
    public String imageVersionId;
    @AuraEnabled
    public String resolvedImageUrl;
    @AuraEnabled
    public String matrixColor;
    @AuraEnabled
    public Integer matrixSpeed;
    @AuraEnabled
    public Integer matrixOpacity;
  }

  public class UploadResult {
    @AuraEnabled
    public String versionId;
    @AuraEnabled
    public String url;
  }

  /** Saved settings for one object, or null when none were saved. */
  @AuraEnabled
  public static Settings getSettings(String objectApiName) {
    if (String.isBlank(objectApiName)) {
      return null;
    }
    Page_Background_Setting__c row = Page_Background_Setting__c.getInstance(
      settingName(objectApiName)
    );
    return row == null ? null : toSettings(row);
  }

  /** Validates and saves settings for one object; returns what was stored. */
  @AuraEnabled
  public static Settings saveSettings(
    String objectApiName,
    String settingsJson
  ) {
    requireAdmin();
    if (String.isBlank(objectApiName)) {
      throw error('Object API name is required.');
    }
    Settings input;
    try {
      input = (Settings) System.JSON.deserialize(settingsJson, Settings.class);
    } catch (Exception e) {
      throw error('Settings could not be read.');
    }
    if (input == null || !EFFECTS.contains(input.effect)) {
      throw error('Effect must be Color, Image or Matrix.');
    }
    String imageUrl = String.isBlank(input.imageUrl)
      ? null
      : input.imageUrl.trim();
    if (
      imageUrl != null &&
      (imageUrl.length() > 255 || !SAFE_URL.matcher(imageUrl).matches())
    ) {
      throw error(
        'Image URL must start with https:// or / and be 255 characters or fewer.'
      );
    }
    String versionId = String.isBlank(input.imageVersionId)
      ? null
      : input.imageVersionId.trim();
    if (versionId != null && !isContentVersionId(versionId)) {
      throw error('Image Version Id must be a ContentVersion Id.');
    }

    String name = settingName(objectApiName);
    Page_Background_Setting__c row = Page_Background_Setting__c.getInstance(
      name
    );
    if (row == null) {
      row = new Page_Background_Setting__c(Name = name);
    }
    row.Effect__c = input.effect;
    row.Color__c = normalizeHex(input.color);
    row.Image_Url__c = imageUrl;
    row.Image_Version_Id__c = versionId;
    row.Matrix_Color__c = normalizeHex(input.matrixColor);
    row.Matrix_Speed__c = clamp(input.matrixSpeed, 5, 60);
    row.Matrix_Opacity__c = clamp(input.matrixOpacity, 10, 100);
    upsert row;
    return toSettings(row);
  }

  /**
   * Stores an uploaded image as a File and creates a distribution link for it.
   * base64Data is the file content without the "data:...;base64," prefix.
   */
  @AuraEnabled
  public static UploadResult uploadImage(String fileName, String base64Data) {
    requireAdmin();
    String ext = String.isBlank(fileName) || !fileName.contains('.')
      ? ''
      : fileName.substringAfterLast('.').toLowerCase();
    if (!IMAGE_EXTENSIONS.contains(ext)) {
      throw error('Only PNG, JPG, GIF or WebP images can be uploaded.');
    }
    if (String.isBlank(base64Data)) {
      throw error('The file is empty.');
    }
    Blob data = EncodingUtil.base64Decode(base64Data);
    if (data.size() == 0) {
      throw error('The file is empty.');
    }
    if (data.size() > maxBytes) {
      throw error('Images can be at most ' + (maxBytes / 1024) + ' KB.');
    }

    String title = fileName.substringBeforeLast('.').left(200);
    ContentVersion cv = new ContentVersion(
      Title = title,
      PathOnClient = fileName,
      VersionData = data
    );
    insert cv;

    ContentDistribution dist = new ContentDistribution(
      Name = ('Page background: ' + title).left(100),
      ContentVersionId = cv.Id,
      PreferencesAllowViewInBrowser = true,
      PreferencesLinkLatestVersion = true,
      PreferencesNotifyOnVisit = false,
      PreferencesPasswordRequired = false,
      PreferencesAllowOriginalDownload = true
    );
    insert dist;

    UploadResult result = new UploadResult();
    result.versionId = cv.Id;
    result.url = resolveVersionUrl(cv.Id);
    return result;
  }

  // ---- helpers ----

  private static Settings toSettings(Page_Background_Setting__c row) {
    Settings s = new Settings();
    s.effect = row.Effect__c;
    s.color = row.Color__c;
    s.imageUrl = row.Image_Url__c;
    s.imageVersionId = row.Image_Version_Id__c;
    s.matrixColor = row.Matrix_Color__c;
    s.matrixSpeed = row.Matrix_Speed__c == null
      ? null
      : row.Matrix_Speed__c.intValue();
    s.matrixOpacity = row.Matrix_Opacity__c == null
      ? null
      : row.Matrix_Opacity__c.intValue();
    s.resolvedImageUrl = String.isNotBlank(s.imageVersionId)
      ? resolveVersionUrl(s.imageVersionId)
      : s.imageUrl;
    return s;
  }

  /** Distribution download link when one exists, otherwise the same-org file servlet. */
  private static String resolveVersionUrl(String versionId) {
    List<ContentDistribution> links = [
      SELECT ContentDownloadUrl
      FROM ContentDistribution
      WHERE ContentVersionId = :versionId
      ORDER BY CreatedDate DESC
      LIMIT 1
    ];
    if (!links.isEmpty() && String.isNotBlank(links[0].ContentDownloadUrl)) {
      return links[0].ContentDownloadUrl;
    }
    return SERVLET_PREFIX + versionId;
  }

  private static String settingName(String objectApiName) {
    return objectApiName.trim().left(38);
  }

  private static Boolean isContentVersionId(String value) {
    if (
      !value.startsWith('068') || (value.length() != 15 && value.length() != 18)
    ) {
      return false;
    }
    try {
      return Id.valueOf(value).getSobjectType() == ContentVersion.SObjectType;
    } catch (Exception e) {
      return false;
    }
  }

  private static String normalizeHex(String value) {
    return value != null && HEX.matcher(value.trim()).matches()
      ? value.trim().toUpperCase()
      : null;
  }

  private static Integer clamp(Integer value, Integer low, Integer high) {
    if (value == null) {
      return null;
    }
    return Math.max(low, Math.min(high, value));
  }

  private static void requireAdmin() {
    if (!FeatureManagement.checkPermission(ADMIN_PERMISSION)) {
      throw error(
        'You need the Page Background Admin permission to change page backgrounds.'
      );
    }
  }

  private static AuraHandledException error(String message) {
    AuraHandledException e = new AuraHandledException(message);
    e.setMessage(message);
    return e;
  }
}
