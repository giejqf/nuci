# SPDX-License-Identifier: Apache-2.0
#
# NuCI app: Advanced reboot (apps/nuci-app-advanced-reboot).

include $(TOPDIR)/rules.mk

NUCI_APP_ID:=advanced-reboot
NUCI_APP_TITLE:=NuCI app: Advanced reboot
NUCI_APP_DEPENDS:=+uboot-envtools +mtd +squashfs-tools-unsquashfs +NAND_SUPPORT:ubi-utils
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

$(eval $(call BuildPackage,$(PKG_NAME)))
