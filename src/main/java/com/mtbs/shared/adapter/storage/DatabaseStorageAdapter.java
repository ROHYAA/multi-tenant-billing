package com.mtbs.shared.adapter.storage;

import com.mtbs.shared.port.StoragePort;
import com.mtbs.shared.config.StorageProperties;
import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * Keeps file contents in the shop's database schema, so they survive redeploys.
 * Keys written before this adapter are still read from local disk.
 */
@Component
public class DatabaseStorageAdapter implements StoragePort {

    private static final String PREFIX = "db/";

    private final StoredFileRepository files;
    private final LocalDiskStorageAdapter disk;

    public DatabaseStorageAdapter(StoredFileRepository files, StorageProperties properties) {
        this.files = files;
        this.disk = new LocalDiskStorageAdapter(properties);
    }

    @Override
    public String store(String originalFilename, String contentType, byte[] content) {
        String key = PREFIX + UUID.randomUUID();
        files.save(new StoredFile(key, content));
        return key;
    }

    @Override
    public byte[] retrieve(String storageKey) {
        if (!storageKey.startsWith(PREFIX)) {
            return disk.retrieve(storageKey);
        }
        return files.findById(storageKey)
                .map(StoredFile::getContent)
                .orElseThrow(() -> com.mtbs.shared.exception.ResourceException.notFound("Attachment file", storageKey));
    }

    @Override
    public void delete(String storageKey) {
        if (storageKey.startsWith(PREFIX)) {
            files.deleteById(storageKey);
        } else {
            disk.delete(storageKey);
        }
    }
}
